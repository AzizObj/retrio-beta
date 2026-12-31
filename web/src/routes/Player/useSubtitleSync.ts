// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlatform } from 'stremio/common';
import { useExtra } from 'stremio/common/PlayerExtras';
import { Cue, getOffsetAt, loadCues, readDelay, readTiming, saveTiming, TimingSegment } from 'stremio/common/SubtitleSync';
import { getFile, isReadable } from './subtitleSync';
import useStandstill from './useStandstill';
import type { AutoSyncMenuProps, AutoSyncState, SubtitleTrack, SyncNotice, SyncNoteProps, SyncWait } from './useSubtitles.types';

// Other subtitles that help when the chosen one is not clear after this time, in milliseconds.
const MAX_HELPERS = 4;
const HELPER_LANGUAGE = 'eng';
const HELP_AFTER = 3000;
// Nobody notices a smaller difference, in seconds. It is still taken, but there is no message for it.
const SMALLEST_CHANGE = 0.15;
// A subtitle server that does not answer in this time, in milliseconds, holds nothing up any more.
const HELPER_PATIENCE = 10000;
const TARGET_PATIENCE = 30000;
// A search that broke is tried again after these times, in milliseconds.
const TRY_AGAIN_AFTER = [20000, 60000, 300000];
// The sync found what the hand did when no more than this is left of it, in milliseconds. Nobody moves lines more exactly.
const SAME_DELAY = 250;
// An answer that is there sooner comes before anybody saw a search, in milliseconds.
const AT_ONCE = 400;
// How long the end of a search stays on screen, in milliseconds. What somebody can act on stays longer.
const NOTICE_FOR: Record<SyncNotice['state'], number> = {
    'in-sync': 3000, 'synced': 5000, 'switched': 6000, 'later': 5000, 'no-match': 9000, 'unsure': 7000, 'error': 7000,
};
// With so many subtitles for another film and none for this one, the video is the wrong one.
const MOST_STRANGERS = 3;
const STRANGER = 0;
const FITS = 0.8;

type Answer = {
    id: string,
    segments: TimingSegment[],
};

type SyncResult = {
    id: number,
    // The subtitles inside the file are surer than what is heard.
    // Nothing when the subtitle does not fit what was heard until now. It can still come later.
    answer?: Answer | null,
    // Other subtitles that fit.
    others?: Answer[],
    // It is a subtitle for another video. Without that, nobody can say.
    strange?: boolean,
    // Nothing of the video can be heard. The search goes on, because its source can get better.
    deaf?: boolean,
    error?: string,
    // The shell does not try it again by itself.
    over?: boolean,
};

// The search goes on while the video plays, because the timing can change in the middle of it.
type Run = {
    id: number,
    target: SubtitleTrack,
    // One of the others can take the place of the first one when it fits the video better.
    tracks: { id: string, cues: Cue[], canReplace: boolean }[],
    // The first subtitle of a language, that nobody chose.
    isGuess: boolean,
    // The viewer asked for it, so the end of it is worth a message.
    pressed: boolean,
    refused: boolean,
    // The timing on screen, when there is one already.
    segments: TimingSegment[] | null,
    // What was set by hand until now, and where the viewer was then, in seconds. The first answer takes its place. A later
    // one leaves the lines there where the viewer wanted them.
    delay: number,
    setAt: number,
    // When it began, in milliseconds.
    since: number,
};

type TrackSync = {
    state: AutoSyncState,
    // The user did not accept this timing, so the next run has to find it in another way.
    refused?: boolean,
};

type SubtitleSync = {
    // Nothing where the sync cannot run, or without a subtitle for it.
    menu: AutoSyncMenuProps | null,
    // How much later the sync shows the lines at this place of the video, in milliseconds.
    offsetAt: (time: number | null) => number,
    note: SyncNoteProps | null,
};

type Args = {
    video: {
        state: {
            stream: unknown,
            duration: number | null,
            time: number | null,
            videoParams: unknown,
            audioTracks: { id: string }[],
            selectedAudioTrackId: string | null,
        },
        setExtraSubtitlesTiming: (id: string, segments: TimingSegment[] | null, delay?: number, isRead?: boolean) => void,
    },
    stream?: Stream,
    ready: boolean,
    tracks: SubtitleTrack[],
    // The one on screen, or the one that would be chosen.
    target?: SubtitleTrack,
    targetSelected: boolean,
    embeddedSelected: boolean,
    nothingSelected: boolean,
    manualDelay: number,
    isSameLanguage: (track: SubtitleTrack, language: string) => boolean,
    // The viewer wants this very subtitle, so it is not changed without a press.
    isChosen: (track: SubtitleTrack) => boolean,
    // Another one was taken already, or none, though this one is still on screen.
    isLeft: (track: SubtitleTrack) => boolean,
    onSelect: (track: SubtitleTrack) => void,
    onDelay: (delay: number) => void,
    // How much of the talk each subtitle has in its time, from 0 to 1, for the ones where that is known.
    fits: Record<string, number>,
    onFits: (fits: Record<string, number>, again: boolean) => void,
    // The one of the same language that is a part of the video.
    inside?: SubtitleTrack,
    onInside: (track: SubtitleTrack) => void,
    // Something lies over the note.
    isCovered: boolean,
};

let lastRequestId = 0;

const isNoticeable = (segments: TimingSegment[], duration: number) => {
    return segments.some(({ from }, index) => {
        const to = segments[index + 1]?.from ?? duration;
        return [from, Math.max(from, to - 0.01)].some((time) => Math.abs(getOffsetAt(segments, time)) >= SMALLEST_CHANGE);
    });
};

// A timing that moves nothing is kept as an empty one.
const withoutNothing = (segments: TimingSegment[]) => {
    return segments.some(({ offset, rate }) => offset !== 0 || rate !== 1) ? segments : [];
};

const isSameTiming = (one: TimingSegment[], other: TimingSegment[]) => one.length === other.length && one.every((segment, index) => {
    const { from, offset, rate } = other[index];
    return segment.from === from && segment.offset === offset && segment.rate === rate;
});

// Who moves the subtitle by hand in the meantime knows better.
const isByHand = (current: Run, manualDelay: number) => manualDelay !== 0 && manualDelay !== current.delay;

// What is left of a delay that was set by hand when the sync finds another timing: the lines stay where the viewer put them.
export const keepDelay = (delay: number, setAt: number, before: TimingSegment[], after: TimingSegment[]) => {
    if (delay === 0) return 0;
    const moved = (getOffsetAt(after, setAt) - getOffsetAt(before, setAt)) * 1000;
    const left = Math.round(delay - moved);
    return Math.abs(left) <= Math.min(SAME_DELAY, Math.abs(delay) / 2) ? 0 : left;
};

// Nobody sees a hundredth of a second, so a shown number that would run with the video stands still.
const readOffset = (segments: TimingSegment[], time: number | null) => Math.round(getOffsetAt(segments, (time ?? 0) / 1000) * 100) * 10;

const NO_PROGRESS = { progress: 0, heard: 0 };

// The others of the same language that can still be right, the best first. Where the one before them stands says nothing:
// it goes down in the list as soon as it is known for a wrong one.
export const otherVersions = (tracks: SubtitleTrack[], current: SubtitleTrack, sameLanguage: Args['isSameLanguage'], fits: Record<string, number>, tried: Set<string>) => {
    return tracks.filter((track) => track.id !== current.id && !tried.has(track.id) && fits[track.id] !== STRANGER && sameLanguage(track, current.lang));
};

const useSubtitleSync = (args: Args): SubtitleSync => {
    const { video, ready, target, targetSelected, embeddedSelected, nothingSelected, manualDelay } = args;
    const [notice, setNotice] = useState<SyncNotice | null>(null);
    const [previous, setPrevious] = useState<{ from: SubtitleTrack, to: string } | null>(null);
    const { shell } = usePlatform();
    const available = shell.active && shell.capabilities.subtitleSync;
    const automatic = useExtra('subtitleSync');
    const [syncs, setSyncs] = useState<Record<string, TrackSync | undefined>>({});
    // What the video shows of every subtitle.
    const [timings, setTimings] = useState<Record<string, TimingSegment[] | null>>({});
    // How far it is, and how much was heard for that. The second one grows also where the first one can't.
    const [{ progress, heard }, setProgress] = useState(NO_PROGRESS);
    const [wait, setWait] = useState<SyncWait | null>(null);
    // The lines are still on their way.
    const [isLoading, setLoading] = useState(false);
    // How many searches began, or were asked for again.
    const [turn, setTurn] = useState(0);
    // What the player opened.
    const [address, setAddress] = useState<string | null>(null);
    const run = useRef<Run | null>(null);
    const [coming, setComing] = useState<{ from: string | undefined, to: string } | null>(null);
    // What was downloaded for this video, so nothing is downloaded again when a subtitle comes back.
    const downloads = useRef(new Map<string, Promise<Cue[]>>());
    const triedAgain = useRef(new Map<string, number>());
    // The ones without an answer, and the ones with a timing that was found for this video.
    const missed = useRef(new Set<string>());
    const found = useRef(new Set<string>());
    const argsRef = useRef({ ...args, address, timings });
    argsRef.current = { ...args, address, timings };
    const file = getFile(video.state.videoParams, args.stream);

    const setSync = useCallback((id: string, sync: TrackSync) => {
        setSyncs((syncs) => ({ ...syncs, [id]: sync }));
    }, []);

    // A delay that changes with the timing goes along, so a line on screen stays where it is. Nobody has read a line of a
    // subtitle that was just taken.
    const show = useCallback((track: Pick<SubtitleTrack, 'id'>, segments: TimingSegment[] | null, delay?: number, isRead = true) => {
        // Setting the same one again would only draw, or even load, the subtitle again.
        if (isSameTiming(argsRef.current.timings[track.id] ?? [], segments ?? [])) return;
        argsRef.current.video.setExtraSubtitlesTiming(track.id, segments, delay, isRead);
        setTimings((timings) => ({ ...timings, [track.id]: segments }));
        // Another answer can come before the page is drawn again.
        argsRef.current = { ...argsRef.current, timings: { ...argsRef.current.timings, [track.id]: segments } };
    }, []);

    const readFile = useCallback(() => {
        return getFile(argsRef.current.video.state.videoParams, argsRef.current.stream);
    }, []);

    const save = useCallback((track: Pick<SubtitleTrack, 'id'>, segments?: TimingSegment[] | null) => {
        const file = readFile();
        if (file !== null) saveTiming(file, track.id, segments);
        if (segments) found.current.add(track.id);
        else found.current.delete(track.id);
    }, [readFile]);

    const delayOf = useCallback((track: SubtitleTrack) => {
        const file = readFile();
        return file !== null ? readDelay(file, track.id) : 0;
    }, [readFile]);

    // Without a run only the inside of the video is read, so its answer is there sooner when a subtitle is chosen. A search
    // that is only `helped` by more subtitles is still the same one.
    const send = useCallback((current: Run | null, helped = false) => {
        const { address, video: { state } } = argsRef.current;
        // The answer to the search before it can be on its way.
        const id = helped && current !== null ? current.id : ++lastRequestId;
        if (current !== null) {
            current.id = id;
            if (!helped) setTurn((turn) => turn + 1);
        }
        shell.send('subtitle-sync-start', {
            id,
            file: readFile(),
            url: address ?? '',
            audioTrack: Math.max(0, state.audioTracks.findIndex(({ id }) => id === state.selectedAudioTrackId)),
            time: (state.time ?? 0) / 1000,
            duration: (state.duration ?? 0) / 1000,
            refused: current?.refused === true,
            answered: current !== null && current.segments !== null,
            shown: current?.segments ?? [],
            helped,
            tracks: current?.tracks ?? [],
        });
    }, [readFile, shell.send]);

    const stop = useCallback(() => {
        run.current = null;
    }, []);

    // With nothing to sync, the inside of the video is still read for the next one, unless syncing waits for a press.
    const rest = useCallback(() => {
        if (automatic) send(null);
        else shell.send('subtitle-sync-cancel');
    }, [automatic, send, shell.send]);

    // The other subtitle takes a moment to load, and until then the old one is still on screen.
    const select = useCallback((track: SubtitleTrack) => {
        setComing({ from: argsRef.current.target?.id, to: track.id });
        argsRef.current.onSelect(track);
    }, []);

    const fail = useCallback((current: Run, error: unknown, goesOn = false) => {
        console.error('SubtitleSync', error);
        const { id } = current.target;
        // The shell tries it again by itself, and its answer can still come.
        if (goesOn) {
            setWait('sound');
            return;
        }
        const failed = triedAgain.current.get(id) ?? 0;
        // The timing that is on screen already stays.
        if (current.segments === null) {
            setSync(id, { state: current.pressed ? 'error' : 'idle', refused: current.refused });
            // One that is tried again by itself is told once, unless somebody saw more of it than that it was on its way.
            if (current.pressed || failed === 0 || current.tracks.length > 0) setNotice({ state: 'error', track: current.target });
        }
        stop();
        if (current.segments === null && current.pressed) return;
        triedAgain.current.set(id, failed + 1);
        const { stream } = argsRef.current.video.state;
        setTimeout(() => {
            // Without a state it starts by itself, now or when the viewer comes back to it.
            if (run.current?.target.id === id || argsRef.current.video.state.stream !== stream) return;
            setSyncs((syncs) => syncs[id]?.state === 'error' ? syncs : { ...syncs, [id]: undefined });
        }, TRY_AGAIN_AFTER[Math.min(failed, TRY_AGAIN_AFTER.length - 1)]);
    }, [setSync, stop]);

    const load = useCallback((track: SubtitleTrack, patience: number) => {
        const all = downloads.current;
        const known = all.get(track.id);
        if (known) return known;
        const loading = loadCues(track, patience);
        all.set(track.id, loading);
        loading.catch(() => all.delete(track.id));
        return loading;
    }, []);

    const loadHelpers = useCallback(async (current: Run) => {
        const { tracks, isSameLanguage } = argsRef.current;
        const others = tracks.filter(({ id }) => id !== current.target.id);
        const same = others.filter((track) => isSameLanguage(track, current.target.lang)).slice(0, MAX_HELPERS);
        const english = others.filter((track) => !same.includes(track) && isSameLanguage(track, HELPER_LANGUAGE));
        // One after the other, because subtitle servers refuse many requests at once. Each one helps as soon as it is there.
        for (const track of same.concat(english.slice(0, MAX_HELPERS + 1 - same.length))) {
            const canReplace = current.isGuess && same.includes(track);
            // With a timing on screen, only a better subtitle is of any use.
            if (current.segments !== null && !canReplace) break;
            const cues = await load(track, HELPER_PATIENCE).catch((error) => {
                console.warn('SubtitleSync', error);
                return null;
            });
            if (run.current !== current) return;
            // The answer can have come in the meantime, and the viewer can have chosen this very subtitle.
            const isOfUse = current.isGuess || current.segments === null;
            if (cues === null || !isOfUse) continue;
            current.tracks = current.tracks.concat({ id: track.id, cues, canReplace: canReplace && current.isGuess });
            send(current, true);
        }
        if (current.tracks[0].cues.length === 0 && !current.tracks.some(({ canReplace }) => canReplace)) {
            fail(current, new Error('No subtitle of this language can be read'));
            rest();
        }
    }, [fail, load, rest, send]);

    const start = useCallback(async (track: SubtitleTrack, options: Pick<Run, 'pressed' | 'refused' | 'segments'>) => {
        stop();
        const isGuess = options.segments === null && !argsRef.current.isChosen(track);
        const setAt = (argsRef.current.video.state.time ?? 0) / 1000;
        const current: Run = { ...options, id: 0, target: track, tracks: [], isGuess, delay: delayOf(track), setAt, since: performance.now() };
        run.current = current;
        if (current.segments === null) {
            setProgress(NO_PROGRESS);
            setWait(null);
            setLoading(true);
            setNotice(null);
            setSync(track.id, { state: 'syncing', refused: current.refused });
        }
        try {
            const cues = await load(track, isGuess ? HELPER_PATIENCE : TARGET_PATIENCE).catch((error) => {
                // One that cannot be read is no good guess, and one of the next ones takes its place.
                if (!isGuess) throw error;
                console.warn('SubtitleSync', error);
                return [];
            });
            if (run.current !== current) return;
            setLoading(false);
            current.tracks = [{ id: track.id, cues, canReplace: false }];
            send(current);
            setTimeout(() => {
                if (run.current === current && (isGuess || current.segments === null)) loadHelpers(current);
            }, isGuess ? 0 : HELP_AFTER);
        } catch (error) {
            if (run.current === current) fail(current, error);
        }
    }, [delayOf, fail, load, loadHelpers, send, setSync, stop]);

    const apply = useCallback((current: Run, track: SubtitleTrack, segments: TimingSegment[]) => {
        const { video, manualDelay, onDelay } = argsRef.current;
        const before = current.segments;
        const first = before === null;
        if (first && isByHand(current, manualDelay)) return;

        const noticeable = isNoticeable(segments, (video.state.duration ?? 0) / 1000);
        const timing = withoutNothing(segments);
        const switched = track.id !== current.target.id;
        const delay = before !== null ? keepDelay(manualDelay, current.setAt, before, timing) : current.pressed ? 0 : manualDelay;
        current.segments = timing;
        if (switched) {
            // The other one gets its saved timing as soon as it is on screen. This one is heard again when it comes back.
            stop();
            setSyncs((syncs) => ({ ...syncs, [current.target.id]: undefined, [track.id]: undefined }));
            // The viewer moved it by hand another time, so it stays the way it was left.
            if (delayOf(track) === 0) {
                save(track, timing);
                show(track, timing.length > 0 ? timing : null, 0, false);
            }
            select(track);
        } else {
            save(track, timing);
            show(track, timing.length > 0 ? timing : null, delay);
            setSync(track.id, { state: noticeable ? 'synced' : 'in-sync' });
            current.delay = delay;
            if (delay !== manualDelay) onDelay(delay);
            argsRef.current = { ...argsRef.current, manualDelay: delay };
        }
        // It is one that can be offered again.
        missed.current.delete(track.id);
        // Who saw the search, or asked for it, sees how it ended. Nobody saw one that was over at once.
        const isSeen = current.pressed || performance.now() - current.since >= AT_ONCE;
        if (!switched && (!first || !noticeable && !isSeen)) return;
        if (switched) setPrevious({ from: current.target, to: track.id });
        setNotice({
            state: switched ? 'switched' : noticeable ? 'synced' : 'in-sync',
            track,
            offset: readOffset(segments, video.state.time),
            parts: segments.length,
        });
    }, [delayOf, save, select, setSync, show, stop]);

    const onResult = useCallback(({ id, answer, others = [], strange = true, deaf, error, over }: SyncResult) => {
        const current = run.current;
        if (current === null || current.id !== id || argsRef.current.isLeft(current.target)) return;
        const { tracks, isSameLanguage, manualDelay } = argsRef.current;
        // Who moves a subtitle by hand wants this one.
        const isChosen = !current.isGuess || argsRef.current.isChosen(current.target) || manualDelay !== 0;
        const track = answer && [current.target, ...tracks].find(({ id }) => id === answer.id);
        if (answer && !track) {
            // It is not in the list any more, and the others are still worth something.
            current.tracks = current.tracks.filter(({ id }) => id !== answer.id);
            send(current);
            return;
        }
        if (answer && track) {
            if (track !== current.target && isChosen) {
                // It was only a guess, but it is the choice of the viewer by now.
                current.isGuess = false;
                current.tracks = current.tracks.slice(0, 1);
                send(current);
                return;
            }
            apply(current, track, answer.segments);
            return;
        }
        if (error) {
            fail(current, error, !over);
            return;
        }
        // Nothing is known about a subtitle that nobody could check.
        if (deaf) {
            setWait('sound');
            return;
        }
        // The timing that is on screen already stays.
        if (current.segments !== null) return;

        const other = others
            .map(({ id, segments }) => ({ track: tracks.find((track) => track.id === id), segments }))
            .find(({ track }) => track !== undefined && isSameLanguage(track, current.target.lang));
        if (other?.track && (current.pressed || !isChosen)) {
            apply(current, other.track, other.segments);
            return;
        }

        const state = strange ? 'no-match' : 'unsure';
        missed.current.add(current.target.id);
        setSync(current.target.id, { state, refused: current.refused });
        setNotice({ state, track: current.target });
    }, [apply, fail, send, setSync]);

    useEffect(() => {
        if (!available) return;

        const onPropChange = ({ name, data }: { name: string, data: unknown }) => {
            if (name === 'path') setAddress(typeof data === 'string' ? data : null);
        };
        const onProgress = ({ id, progress, heard, waits }: { id: number, progress: number, heard: number, waits?: SyncWait | null }) => {
            if (run.current?.id === id && Number.isFinite(progress)) {
                setProgress((last) => ({ progress: Math.min(1, Math.max(last.progress, progress)), heard }));
                setWait(waits ?? null);
            }
        };

        const onFits = ({ id, fits, again = false }: { id: number, fits: Record<string, number>, again?: boolean }) => {
            const current = run.current;
            // The file is also read while nothing is synced.
            if (id !== (again ? lastRequestId : current?.id)) return;
            argsRef.current.onFits(fits, again);
            if (!again) return;
            // What was heard was not this film. So nothing of it counts any more, and the search begins once more.
            setProgress(NO_PROGRESS);
            setWait(null);
            setNotice(null);
            missed.current.clear();
            const shown = Object.entries(argsRef.current.timings).filter(([, segments]) => segments !== null).map(([id]) => id);
            // One that was in time already is not among the shown ones.
            new Set(shown.concat(Array.from(found.current))).forEach((id) => {
                save({ id });
                show({ id }, null);
            });
            if (current !== null) current.segments = null;
            setSyncs(current === null ? {} : { [current.target.id]: { state: 'syncing', refused: current.refused } });
        };

        shell.on('mpv-prop-change', onPropChange);
        shell.on('subtitle-sync-fits', onFits);
        shell.on('subtitle-sync-progress', onProgress);
        shell.on('subtitle-sync-result', onResult);

        return () => {
            shell.off('mpv-prop-change', onPropChange);
            shell.off('subtitle-sync-fits', onFits);
            shell.off('subtitle-sync-progress', onProgress);
            shell.off('subtitle-sync-result', onResult);
        };
    }, [available, onResult, shell.on, shell.off]);

    // Nothing is heard any more once the viewer leaves the video.
    useEffect(() => {
        setNotice(null);
        setPrevious(null);
        setSyncs({});
        setTimings({});
        downloads.current = new Map();
        triedAgain.current = new Map();
        missed.current = new Set();
        return () => {
            stop();
            if (available) shell.send('subtitle-sync-cancel');
        };
    }, [available, shell.send, stop, video.state.stream]);

    // The inside of the video is read while the subtitles are still on their way.
    useEffect(() => {
        if (available && automatic && isReadable(address) && run.current === null) send(null);
    }, [address, automatic, available, send]);

    // The lines are on their way before the subtitle is on screen, so the search waits for nothing then.
    useEffect(() => {
        if (!available || !automatic || target === undefined || embeddedSelected || nothingSelected) return;
        load(target, argsRef.current.isChosen(target) ? TARGET_PATIENCE : HELPER_PATIENCE).catch(() => { /* The search asks again, and it tells what is wrong. */ });
    }, [automatic, available, embeddedSelected, load, nothingSelected, target?.id]);

    // Another choice of the viewer ends the search for the one before. When that one comes back, it starts again.
    useEffect(() => {
        const id = run.current?.target.id;
        if (id === undefined || (!embeddedSelected && !nothingSelected && id === target?.id)) return;
        stop();
        rest();
        setSyncs((syncs) => ({ ...syncs, [id]: undefined }));
    }, [embeddedSelected, nothingSelected, rest, stop, target?.id]);

    // Another language can be said at other times.
    useEffect(() => {
        missed.current.clear();
        const current = run.current;
        if (current === null || current.tracks.length === 0) return;
        if (current.segments === null) {
            setProgress(NO_PROGRESS);
            setWait(null);
            setNotice(null);
            setSync(current.target.id, { state: 'syncing', refused: current.refused });
        }
        send(current);
    }, [address, send, setSync, video.state.selectedAudioTrackId]);

    // Nobody looks for the timing of a subtitle that is moved by hand. Back at zero, it starts again. With a timing on
    // screen the hand only adds to it, and the film is still followed.
    useEffect(() => {
        const current = run.current;
        const { target, video: { state } } = argsRef.current;
        const id = target?.id;
        if (current !== null) {
            const byHand = isByHand(current, manualDelay);
            current.delay = manualDelay;
            if (!byHand) return;
            current.setAt = (state.time ?? 0) / 1000;
            current.isGuess = false;
            if (current.segments !== null) return;
            stop();
            rest();
            setSync(current.target.id, { state: 'idle', refused: current.refused });
        } else if (manualDelay === 0 && id !== undefined) {
            setSyncs((syncs) => ({ ...syncs, [id]: undefined }));
        }
    }, [manualDelay, rest, setSync, stop]);

    // A known timing is on screen at once, and is looked at again while the video plays.
    useEffect(() => {
        if (!available || !ready || !targetSelected || target === undefined || file === null || address === null || syncs[target.id]) return;

        const saved = readTiming(file, target.id);
        if (saved) {
            show(target, saved.length > 0 ? saved : null, undefined, false);
            setSync(target.id, { state: isNoticeable(saved, (argsRef.current.video.state.duration ?? 0) / 1000) ? 'synced' : 'in-sync' });
        } else {
            setSync(target.id, { state: 'idle', refused: saved === null });
        }
        const isFree = argsRef.current.manualDelay === 0 || saved !== undefined;
        if (automatic && saved !== null && isFree && isReadable(address)) {
            start(target, { pressed: false, refused: false, segments: saved ?? null });
        }
    }, [address, automatic, available, file, ready, setSync, show, start, syncs, target, targetSelected]);

    useEffect(() => setComing(null), [target?.id]);

    // What is said about a subtitle goes when the viewer takes another one, not while that one is still on its way.
    const isShown = (id: string) => id === target?.id || coming !== null && coming.to === id && coming.from === target?.id;
    const isPreviousOver = previous !== null && (nothingSelected || embeddedSelected || !isShown(previous.to));
    const isNoticeOver = notice !== null && (nothingSelected || embeddedSelected || !isShown(notice.track.id));

    useEffect(() => {
        if (isPreviousOver) setPrevious(null);
    }, [isPreviousOver]);

    useEffect(() => {
        if (isNoticeOver) setNotice(null);
    }, [isNoticeOver]);

    // Nobody reads it under a menu.
    useEffect(() => {
        if (!notice || args.isCovered) return;
        const timeout = setTimeout(() => setNotice(null), NOTICE_FOR[notice.state]);
        return () => clearTimeout(timeout);
    }, [args.isCovered, notice]);

    const sync = target && syncs[target.id];
    const state: AutoSyncState = embeddedSelected ? 'inside' : !ready ? 'preparing' : sync?.state ?? 'idle';
    // When nothing new is heard, the number says nothing, so it goes after a word about that. The search goes on without it.
    const isSearching = state === 'syncing' && targetSelected;
    const stands = useStandstill(isSearching && !isLoading ? heard : null, turn);
    // It goes from one state to the next in its place, and not away and back.
    const [isHidden, setHidden] = useState(false);

    useEffect(() => {
        const { target } = argsRef.current;
        setHidden(stands);
        if (stands && target !== undefined) setNotice({ state: 'later', track: target, wait });
        else setNotice((notice) => notice?.state === 'later' ? null : notice);
    }, [stands]);

    const onClick = useCallback(() => {
        if (target === undefined || file === null) return;
        setNotice(null);
        if (previous?.to === target.id) {
            stop();
            rest();
            setPrevious(null);
            // It was not wanted, so it does not start by itself again.
            save(previous.from, null);
            select(previous.from);
            return;
        }
        // Nobody sees a search that stands still, so who presses then wants to see it. It keeps what it heard.
        if (stands && run.current !== null) {
            run.current.pressed = true;
            setHidden(false);
            setTurn((turn) => turn + 1);
            return;
        }
        if (state === 'syncing' || state === 'synced') {
            stop();
            rest();
            if (state === 'synced') {
                show(target, null, 0);
                save(target, null);
                // One number is shown for both, so the original timing is without what was added by hand too.
                argsRef.current.onDelay(0);
            }
            setSync(target.id, { state: 'idle', refused: state === 'synced' || sync?.refused });
            return;
        }
        if (!targetSelected) select(target);
        start(target, { pressed: true, refused: sync?.refused === true || state === 'in-sync', segments: null });
    }, [file, previous, rest, save, select, setSync, show, stands, start, state, stop, sync?.refused, target, targetSelected]);

    const enabled = !nothingSelected && !embeddedSelected && state !== 'preparing' && file !== null;
    const hasMenu = available && (target !== undefined || embeddedSelected);
    const menuState = previous && previous.to === target?.id ? 'synced' : state === 'syncing' && stands ? 'idle' : state;
    const percent = Math.round(progress * 100) || null;
    const menu = useMemo(() => hasMenu ? { state: menuState, progress: percent, enabled, onClick } : null,
        [enabled, hasMenu, onClick, percent, menuState]);
    const timing = target && timings[target.id];
    const offsetAt = useCallback((time: number | null) => timing ? readOffset(timing, time) : 0, [timing]);

    // The shell gets first choice of replacements. Only a final mismatch offers
    // the following tracks, and a late answer for the old request cannot win.
    const isMissed = notice?.state === 'no-match' || notice?.state === 'unsure';
    const others = isMissed ? otherVersions(args.tracks, notice.track, args.isSameLanguage, args.fits, missed.current) : [];
    const next: SyncNoteProps['next'] = !isMissed ? null : args.inside !== undefined ? 'inside' : others.length > 0 ? 'other' : null;
    const known = Object.values(args.fits);
    const isStrangeVideo = isMissed && known.filter((fit) => fit === STRANGER).length >= MOST_STRANGERS && !known.some((fit) => fit >= FITS);
    const act = () => {
        if (!isMissed) return onClick();
        if (run.current?.target.id !== notice.track.id || run.current.segments !== null) return;
        if (args.inside !== undefined) {
            // An answer that comes late would take its place.
            stop();
            rest();
            return args.onInside(args.inside);
        }
        if (others.length === 0) return;
        select(others[0]);
        start(others[0], { pressed: true, refused: false, segments: null });
    };
    const about = { next, remaining: others.length, isStrangeVideo, act };
    // A download that failed is tried again without a word, and whoever asked for it sees it.
    const isQuiet = isLoading && target !== undefined && run.current?.pressed !== true && triedAgain.current.has(target.id);
    const note: SyncNoteProps | null = notice !== null ? { ...notice, wait: notice.wait ?? null, progress: null, ...about } :
        hasMenu && target !== undefined && isSearching && !isHidden && !isQuiet ? { state: isLoading ? 'preparing' : 'syncing', track: target, wait, progress: percent, ...about } : null;
    return { menu, note, offsetAt };
};

export default useSubtitleSync;
