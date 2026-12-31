// Copyright (C) 2017-2026 Smart code 203358507

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CONSTANTS, getKeyboardShortcutKeys, languages, useFileDropListener, useInterval, useSettings, useShortcut, useTimeout, useToast } from 'stremio/common';
import {
    getSubtitleDelayStepMultiplier,
    snapSubtitleDelay,
    SUBTITLES_DELAY_REPEAT_DELAY_MS,
    SUBTITLES_DELAY_REPEAT_INTERVAL_MS,
    SUBTITLES_DELAY_STEP_MS,
} from './subtitleDelay';
import { readDelay, saveDelay } from 'stremio/common/SubtitleSync';
import { isPart, orderInside, UNUSABLE_GRADE } from 'stremio/common/Subtitles';
import { hasSubtitleLanguage, toSubtitleLanguage } from 'stremio/common/subtitleLanguages';
import readText from '../Details/Streams/readText';
import { getFile } from './subtitleSync';
import useCheckedSubtitles from './useCheckedSubtitles';
import useRankedSubtitles from './useRankedSubtitles';
import useSubtitleSync from './useSubtitleSync';
import type {
    LiveSyncState,
    SubtitleSource,
    SubtitleTrack,
    UseSubtitlesArgs,
    UseSubtitlesResult,
} from './useSubtitles.types';

export const EXTERNAL_SUBTITLE_LOAD_ERROR = 70;

// Add-ons do not answer together. A clearly better subtitle that comes in the first moments of the film, in milliseconds,
// still takes the place of one that nobody chose. After that, a change would only disturb.
const BETTER_WITHIN = 10000;

const NO_FITS: Record<string, number> = {};

type KnownFits = { of: unknown, sound: string | null, fits: Record<string, number> };

const withFallbackLabels = (tracks?: SubtitleTrack[] | null): SubtitleTrack[] => {
    if (!Array.isArray(tracks)) {
        return [];
    }

    return tracks.map((track) => ({
        ...track,
        // Never the address, because it can hold a key of the viewer.
        label: track.label || '',
    }));
};

const getLiveSyncState = (loading: boolean, previewAvailable: boolean): LiveSyncState => {
    if (loading) {
        return 'preparing';
    }

    return previewAvailable ? 'ready' : 'disabled';
};

const findTrackById = (tracks: SubtitleTrack[], id?: string | null) => {
    if (!id) {
        return undefined;
    }

    return tracks.find((track) => track.id === id);
};

const normalizeLanguage = (language?: string | null) => {
    if (!language) {
        return undefined;
    }

    const value = language.trim();
    const normalized = languages.find(value) ?? languages.find(value.toLowerCase());

    return normalized?.code;
};

const isSameLanguage = (track: SubtitleTrack, language: string) => {
    const languageCode = normalizeLanguage(language);

    return languageCode !== undefined && normalizeLanguage(track.lang) === languageCode;
};

const findTrackByLanguage = (tracks: SubtitleTrack[], language?: string | null) => {
    const languageCode = normalizeLanguage(language);
    if (!languageCode) {
        return undefined;
    }

    return tracks.find((track) => normalizeLanguage(track.lang) === languageCode);
};

type SubtitleCandidate = {
    source: SubtitleSource,
    id?: string,
    language?: string,
};

type ResolvedSubtitleCandidate = {
    source: SubtitleSource,
    rank: number,
    track: SubtitleTrack,
};

type SubtitleDelayHold = {
    direction: number,
    key: string,
    repeated: boolean,
    startedAt: number,
    stream: unknown,
    value: number,
};

const candidateMatchesTrack = (
    candidate: SubtitleCandidate,
    source: SubtitleSource,
    track: SubtitleTrack,
) => {
    if (candidate.source !== source || (candidate.id && candidate.id !== track.id)) {
        return false;
    }

    return !candidate.language || normalizeLanguage(track.lang) === candidate.language;
};

const resolveCandidate = (
    candidate: SubtitleCandidate,
    subtitlesTracks: SubtitleTrack[],
    extraSubtitlesTracks: SubtitleTrack[],
) => {
    const tracks = candidate.source === 'embedded' ? subtitlesTracks : extraSubtitlesTracks;
    const track = candidate.id ?
        findTrackById(tracks, candidate.id)
        :
        findTrackByLanguage(tracks, candidate.language);

    return track && (!candidate.language || normalizeLanguage(track.lang) === candidate.language) ?
        track
        :
        undefined;
};

const buildCandidates = (
    savedTrack: SubtitlesTrackState | null | undefined,
    subtitlesEnabled: boolean | undefined,
    globalLanguage: string | null,
    secondaryLanguage: string | null,
) => {
    const candidates: SubtitleCandidate[] = [];
    const languagesOrder: string[] = [];
    const savedLanguage = normalizeLanguage(savedTrack?.language);
    const savedSource: SubtitleSource | undefined = savedTrack ?
        (savedTrack.embedded ? 'embedded' : 'external')
        :
        undefined;
    const sources: SubtitleSource[] = savedSource === 'external' ?
        ['external', 'embedded']
        :
        ['embedded', 'external'];

    const addLanguage = (language?: string) => {
        if (language && !languagesOrder.includes(language)) {
            languagesOrder.push(language);
        }
    };

    if (savedSource && savedTrack?.id) {
        candidates.push({
            source: savedSource,
            id: savedTrack.id,
            ...(savedLanguage ? { language: savedLanguage } : {}),
        });
    }

    addLanguage(savedLanguage);
    addLanguage(normalizeLanguage(globalLanguage));
    addLanguage(normalizeLanguage(secondaryLanguage));
    if (subtitlesEnabled) {
        addLanguage(normalizeLanguage(CONSTANTS.DEFAULT_SUBTITLES_LANGUAGE));
    }

    // Keep language ahead of source so the selected language can cross source types.
    languagesOrder.forEach((language) => {
        sources.forEach((source) => candidates.push({ source, language }));
    });

    return candidates;
};

const resolveBestCandidate = (
    candidates: SubtitleCandidate[],
    subtitlesTracks: SubtitleTrack[],
    extraSubtitlesTracks: SubtitleTrack[],
): ResolvedSubtitleCandidate | undefined => {
    for (let rank = 0; rank < candidates.length; rank++) {
        const candidate = candidates[rank];
        const track = resolveCandidate(candidate, subtitlesTracks, extraSubtitlesTracks);
        if (track) {
            return { source: candidate.source, rank, track };
        }
    }

    return undefined;
};

const findCandidateRank = (
    candidates: SubtitleCandidate[],
    source: SubtitleSource,
    track: SubtitleTrack,
) => {
    return candidates.findIndex((candidate) => candidateMatchesTrack(candidate, source, track));
};

const useSubtitles = ({
    player,
    video,
    settings,
    hasPremium,
    streamStateChanged,
    menusOpen,
    routeFocused,
    closeMenus,
    closeSubtitlesMenu,
    toggleSubtitlesMenu,
    openLiveSyncMenu,
}: UseSubtitlesArgs): UseSubtitlesResult => {
    const { t } = useTranslation();
    const { setSubtitlesTrack, setSubtitlesDelay, setSubtitlesSize, setSubtitlesOffset } = video;
    const toast = useToast();
    const [, updateSettings] = useSettings();
    const videoRef = useRef(video);
    const settingsRef = useRef(settings);
    const trackSelectionLocked = useRef(false);
    const appliedTrack = useRef<{ id: string, source: SubtitleSource } | null>(null);
    const startedAt = useRef<{ stream: unknown, time: number } | null>(null);
    const [readyStream, setReadyStream] = useState<unknown | null>(null);
    const [loadingExtraSubtitleId, setLoadingExtraSubtitleId] = useState<string | null>(null);
    // The subtitles that could not be loaded, the last one at the end.
    const [brokenTracks, setBrokenTracks] = useState<string[]>([]);
    // The delay set by hand comes back with the same file and subtitle, and nowhere else.
    const file = getFile(video.state.videoParams, player.selected?.stream);
    const selectedTrackId = video.state.selectedExtraSubtitlesTrackId ?? video.state.selectedSubtitlesTrackId;
    const [, refreshDelay] = useReducer((count: number) => count + 1, 0);
    const manualDelay = file !== null && selectedTrackId !== null ? readDelay(file, selectedTrackId) : 0;
    const manualDelayRef = useRef(manualDelay);
    manualDelayRef.current = manualDelay;
    const selectedTrackIdRef = useRef(selectedTrackId);
    selectedTrackIdRef.current = selectedTrackId;
    const fileRef = useRef(file);
    fileRef.current = file;
    const subtitleDelayHold = useRef<SubtitleDelayHold | null>(null);
    const subtitleDelayInterval = useInterval(SUBTITLES_DELAY_REPEAT_INTERVAL_MS);
    const subtitleDelayTimeout = useTimeout(SUBTITLES_DELAY_REPEAT_DELAY_MS);

    videoRef.current = video;
    settingsRef.current = settings;

    useEffect(() => {
        if (video.state.stream !== null &&
            video.state.loaded === true &&
            video.state.buffering === false &&
            video.state.videoParams !== null) {
            if (startedAt.current?.stream !== video.state.stream) startedAt.current = { stream: video.state.stream, time: performance.now() };
            setReadyStream((readyStream: unknown) => readyStream === video.state.stream ?
                readyStream
                :
                video.state.stream);
        }
    }, [
        video.state.buffering,
        video.state.loaded,
        video.state.stream,
        video.state.videoParams,
    ]);

    const streamSubtitles = useMemo(() => {
        return withFallbackLabels(player.selected?.stream.subtitles);
    }, [player.selected]);

    const externalSubtitles = useMemo(() => {
        return withFallbackLabels(player.subtitles);
    }, [player.subtitles]);

    const subtitlesLanguage = toSubtitleLanguage(settings.subtitlesLanguage);
    const secondarySubtitlesLanguage = toSubtitleLanguage(settings.secondarySubtitlesLanguage);
    const subtitleTracks = useMemo(() => orderInside(video.state.subtitlesTracks.filter(hasSubtitleLanguage)), [video.state.subtitlesTracks]);
    const stream = player.selected?.stream;
    const { filename: playedName = null, fpsMilli = null } = (video.state.videoParams ?? {}) as { filename?: string | null, fpsMilli?: number | null };
    const film = useMemo(() => ({
        names: [stream?.behaviorHints?.filename, playedName],
        words: readText(`${stream?.name ?? ''}\n${stream?.description ?? ''}`),
        season: player.seriesInfo?.season,
        episode: player.seriesInfo?.episode,
        fps: fpsMilli === null ? null : fpsMilli / 1000,
    }), [stream, playedName, fpsMilli, player.seriesInfo?.season, player.seriesInfo?.episode]);
    const usableTracks = useRef<SubtitleTrack[]>([]);
    const shownTrack = findTrackById(video.state.extraSubtitlesTracks, selectedTrackId) ?? findTrackById(video.state.subtitlesTracks, selectedTrackId);
    const checkedLanguage = normalizeLanguage(shownTrack?.lang ?? subtitlesLanguage) ?? null;
    const openedTracks = useCheckedSubtitles({
        stream: video.state.stream,
        duration: video.state.duration,
        isRunning: video.state.loaded === true && video.state.buffering === false && video.state.paused === false,
        language: checkedLanguage,
        count: video.state.extraSubtitlesTracks.filter(({ lang }) => normalizeLanguage(lang) === checkedLanguage).length,
        tracksRef: usableTracks,
    });
    // What the sync found out about them. It holds for this video and its sound only: in a commentary somebody else talks.
    const [{ of: fitsOf, sound: fitsSound, fits: knownFits }, setFits] = useState<KnownFits>({ of: null, sound: null, fits: NO_FITS });
    const fits = fitsOf === video.state.stream && fitsSound === video.state.selectedAudioTrackId ? knownFits : NO_FITS;
    const addFits = useCallback((found: Record<string, number>, again: boolean) => {
        const { stream, selectedAudioTrackId: sound } = videoRef.current.state;
        setFits((last) => ({ of: stream, sound, fits: { ...(!again && last.of === stream && last.sound === sound ? last.fits : NO_FITS), ...found } }));
    }, []);
    const { tracks: rankedTracks, about: rankedAbout } = useRankedSubtitles({
        tracks: video.state.extraSubtitlesTracks,
        installed: externalSubtitles,
        film,
        broken: brokenTracks,
        opened: openedTracks,
        fits,
        isOpen: menusOpen,
    });
    usableTracks.current = rankedTracks.filter(({ id, lang }) => normalizeLanguage(lang) === checkedLanguage && (rankedAbout.get(id)?.grade ?? UNUSABLE_GRADE) < UNUSABLE_GRADE);
    const extraSubtitleTracks = useMemo(() => rankedTracks.filter(hasSubtitleLanguage), [rankedTracks]);
    // What can be shown without asking. One with a few lines of the film looks like no subtitle at all, one for another
    // episode is worse, and opening a tool of an add-on can start work that the viewer pays for. Who chose one keeps it.
    const savedTrackId = player.streamState?.subtitleTrack?.id;
    const wholeTracks = useMemo(() => subtitleTracks.filter((track) => !isPart(track) || track.id === savedTrackId), [subtitleTracks, savedTrackId]);
    const fitTracks = useMemo(() => {
        return extraSubtitleTracks.filter(({ id }) => {
            const known = rankedAbout.get(id);
            return !brokenTracks.includes(id) && known?.facts.tool !== true && (known?.isLast !== true || id === savedTrackId);
        });
    }, [extraSubtitleTracks, rankedAbout, brokenTracks, savedTrackId]);
    const allTracks = useMemo(() => {
        return video.state.subtitlesTracks.concat(video.state.extraSubtitlesTracks);
    }, [video.state.extraSubtitlesTracks, video.state.subtitlesTracks]);
    const selectedExtraTrack = useMemo(() => {
        return findTrackById(extraSubtitleTracks, video.state.selectedExtraSubtitlesTrackId);
    }, [extraSubtitleTracks, video.state.selectedExtraSubtitlesTrackId]);
    const autoSyncSelectedId = useRef<string | null>(null);
    const liveSync = hasPremium ?
        getLiveSyncState(
            loadingExtraSubtitleId !== null,
            typeof video.state.selectedExtraSubtitlesTrackId === 'string' && video.state.extraSubtitlesPreview.length > 0,
        )
        :
        null;
    const hasTracks = allTracks.length > 0;
    const applySubtitleStyle = useCallback(() => {
        const currentSettings = settingsRef.current;
        const currentVideo = videoRef.current;

        currentVideo.setSubtitlesSize(currentSettings.subtitlesSize);
        currentVideo.setSubtitlesOffset(currentSettings.subtitlesOffset);
        currentVideo.setSubtitlesTextColor(currentSettings.subtitlesTextColor);
        currentVideo.setSubtitlesBackgroundColor(currentSettings.subtitlesBackgroundColor);
        currentVideo.setSubtitlesOutlineColor(currentSettings.subtitlesOutlineColor);
        currentVideo.setSubtitlesBold(currentSettings.subtitlesBold);
    }, []);

    // Another subtitle starts from zero; the same one again keeps its delay.
    const delayFor = useCallback((track: SubtitleTrack) => {
        const delay = fileRef.current !== null ? readDelay(fileRef.current, track.id) : 0;
        manualDelayRef.current = delay;
        refreshDelay();
        return delay;
    }, []);

    const rememberTrack = useCallback((track: SubtitleTrack, embedded: boolean) => {
        streamStateChanged({
            subtitleTrack: {
                id: track.id,
                embedded,
                language: track.lang,
            },
            subtitlesEnabled: true,
        });
    }, [streamStateChanged]);

    const setExtraSubtitlesTrack = useCallback((id: string | null) => {
        autoSyncSelectedId.current = null;
        if (id === null || videoRef.current.state.selectedExtraSubtitlesTrackId !== id) {
            setLoadingExtraSubtitleId(id);
        }
        videoRef.current.setExtraSubtitlesTrack(id);
    }, []);

    const disableSubtitles = useCallback(() => {
        trackSelectionLocked.current = true;
        appliedTrack.current = null;
        setSubtitlesTrack(null);
        setExtraSubtitlesTrack(null);
        streamStateChanged({ subtitlesEnabled: false });
    }, [streamStateChanged, setSubtitlesTrack, setExtraSubtitlesTrack]);

    const selectEmbeddedTrack = useCallback((track: SubtitleTrack | null) => {
        if (!track) {
            disableSubtitles();
            return;
        }

        trackSelectionLocked.current = true;
        appliedTrack.current = { id: track.id, source: 'embedded' };
        setLoadingExtraSubtitleId(null);
        setSubtitlesTrack(track.id);
        setSubtitlesDelay(delayFor(track));
        rememberTrack(track, true);
    }, [delayFor, disableSubtitles, rememberTrack, setSubtitlesDelay, setSubtitlesTrack]);

    const selectExtraTrack = useCallback((track: SubtitleTrack | null) => {
        if (!track) {
            disableSubtitles();
            return;
        }

        trackSelectionLocked.current = true;
        appliedTrack.current = { id: track.id, source: 'external' };
        setExtraSubtitlesTrack(track.id);
        setSubtitlesDelay(delayFor(track));
        rememberTrack(track, false);
    }, [delayFor, disableSubtitles, rememberTrack, setExtraSubtitlesTrack, setSubtitlesDelay]);

    const changeDelay = useCallback((delay: number) => {
        manualDelayRef.current = delay;
        setSubtitlesDelay(delay);
        if (file !== null && selectedTrackId !== null) saveDelay(file, selectedTrackId, delay);
        refreshDelay();
    }, [file, selectedTrackId, setSubtitlesDelay]);

    // The size and the place of the subtitles are one choice for every video, so they stay after the player is closed.
    const changeSize = useCallback((size: number) => {
        setSubtitlesSize(size);
        updateSettings({ subtitlesSize: size });
    }, [updateSettings, setSubtitlesSize]);

    const updateSize = useCallback((delta: number) => {
        const sizes = CONSTANTS.SUBTITLES_SIZES as number[];
        const sizeIndex = sizes.indexOf(video.state.subtitlesSize ?? -1);
        const nextIndex = Math.max(0, Math.min(sizes.length - 1, sizeIndex + delta));

        changeSize(sizes[nextIndex]);
    }, [changeSize, video.state.subtitlesSize]);

    const changeOffset = useCallback((offset: number) => {
        setSubtitlesOffset(offset);
        updateSettings({ subtitlesOffset: offset });
    }, [updateSettings, setSubtitlesOffset]);

    const openLiveSync = useCallback(() => {
        closeSubtitlesMenu();
        openLiveSyncMenu();
    }, [closeSubtitlesMenu, openLiveSyncMenu]);

    const onSubtitlesDrop = useCallback((file: File, buffer: ArrayBuffer) => {
        videoRef.current.addLocalSubtitles(file.name, buffer);
    }, []);

    useFileDropListener(CONSTANTS.SUPPORTED_LOCAL_SUBTITLES, onSubtitlesDrop);

    useEffect(() => {
        if (video.state.stream !== null) {
            video.addExtraSubtitlesTracks(externalSubtitles);
        }
    }, [externalSubtitles, video.state.stream]);

    useEffect(() => {
        trackSelectionLocked.current = false;
        appliedTrack.current = null;
        setLoadingExtraSubtitleId(null);
        setBrokenTracks((ids) => ids.length === 0 ? ids : []);
    }, [video.state.stream]);

    useEffect(() => {
        // The film can come with a language of its own turned on, even after somebody chose another subtitle.
        const isHidden = allTracks.some((track) => !hasSubtitleLanguage(track) &&
            (track.id === video.state.selectedSubtitlesTrackId || track.id === video.state.selectedExtraSubtitlesTrackId));
        if (trackSelectionLocked.current) {
            if (isHidden) setSubtitlesTrack(null);
            return;
        }

        const subtitlesEnabled = player.streamState?.subtitlesEnabled;

        if (subtitlesEnabled === false || (!subtitlesEnabled && subtitlesLanguage === null && secondarySubtitlesLanguage === null)) {
            if (video.state.selectedSubtitlesTrackId !== null ||
                video.state.selectedExtraSubtitlesTrackId !== null) {
                setSubtitlesTrack(null);
                setExtraSubtitlesTrack(null);
            }
            appliedTrack.current = null;
            return;
        }

        // Nobody chose the first subtitle of a language, so the next one takes its place when it cannot be loaded.
        const candidates = buildCandidates(player.streamState?.subtitleTrack, subtitlesEnabled, subtitlesLanguage, secondarySubtitlesLanguage);
        const bestCandidate = resolveBestCandidate(
            candidates,
            wholeTracks,
            fitTracks,
        );
        const selectedSource: SubtitleSource | undefined = video.state.selectedSubtitlesTrackId !== null ?
            'embedded'
            :
            video.state.selectedExtraSubtitlesTrackId !== null ?
                'external'
                :
                undefined;
        const selectedTrack = selectedSource === 'embedded' ?
            findTrackById(subtitleTracks, video.state.selectedSubtitlesTrackId)
            :
            selectedSource === 'external' ?
                findTrackById(fitTracks, video.state.selectedExtraSubtitlesTrackId)
                :
                undefined;

        if (!bestCandidate) {
            if ((subtitlesEnabled && selectedTrack) || isHidden) {
                setSubtitlesTrack(null);
                setExtraSubtitlesTrack(null);
            }
            appliedTrack.current = null;
            return;
        }

        const selectedRank = selectedTrack && selectedSource ?
            findCandidateRank(candidates, selectedSource, selectedTrack)
            :
            -1;
        const gradeOf = (id: string) => rankedAbout.get(id)?.grade ?? 0;
        const started = startedAt.current?.stream === video.state.stream ? startedAt.current : null;
        const isEarly = started === null || performance.now() - started.time < BETTER_WITHIN;
        // One with half of the film is worse than any change, however late that comes.
        const isLeftBehind = (isEarly || openedTracks[selectedTrack?.id ?? ''] === true) && selectedSource === 'external' && bestCandidate.source === 'external' && selectedTrack !== undefined &&
            gradeOf(bestCandidate.track.id) < gradeOf(selectedTrack.id);
        const trackToApply = selectedRank === bestCandidate.rank && selectedTrack && selectedSource && !isLeftBehind ?
            { source: selectedSource, track: selectedTrack }
            :
            bestCandidate;

        // Reapply once per stream even if the controller already reports the same track.
        if (!isHidden && appliedTrack.current?.id === trackToApply.track.id &&
            appliedTrack.current.source === trackToApply.source) {
            return;
        }

        // The first one is told, and a better one that follows it is not.
        if (trackToApply.source === 'external' && appliedTrack.current?.source === 'external') autoSyncSelectedId.current = trackToApply.track.id;
        trackToApply.source === 'embedded' ?
            setSubtitlesTrack(trackToApply.track.id)
            :
            setExtraSubtitlesTrack(trackToApply.track.id);

        // Selecting an external track resets its delay in stremio-video.
        if (trackToApply.source === 'external' && file !== null) {
            setSubtitlesDelay(readDelay(file, trackToApply.track.id));
        }
        appliedTrack.current = {
            id: trackToApply.track.id,
            source: trackToApply.source,
        };
    }, [
        openedTracks,
        file,
        player.streamState,
        subtitlesLanguage,
        secondarySubtitlesLanguage,
        setSubtitlesTrack,
        setExtraSubtitlesTrack,
        setSubtitlesDelay,
        allTracks,
        fitTracks,
        wholeTracks,
        subtitleTracks,
        rankedAbout,
        video.state.selectedExtraSubtitlesTrackId,
        video.state.selectedSubtitlesTrackId,
        video.state.stream,
    ]);

    // Another subtitle is on its way already, unless the viewer chose this one or it was the last one.
    useEffect(() => {
        const broken = brokenTracks[brokenTracks.length - 1];
        if (broken === undefined) return;

        const isReplaced = !trackSelectionLocked.current && appliedTrack.current !== null && appliedTrack.current.id !== broken;
        if (isReplaced) return;

        toast.show({
            type: 'error',
            title: t('ERROR'),
            message: t(`PLAYER_VIDEO_ERROR_${EXTERNAL_SUBTITLE_LOAD_ERROR}`),
            timeout: 3000,
        });
    }, [brokenTracks, t, toast]);

    useEffect(() => {
        if (video.state.stream !== null && selectedTrackId !== null) {
            videoRef.current.setSubtitlesDelay(manualDelay);
        }
    }, [manualDelay, selectedTrackId, video.state.stream]);

    useEffect(() => {
        if (!hasTracks) {
            closeSubtitlesMenu();
        }
    }, [closeSubtitlesMenu, hasTracks]);

    useEffect(() => {
        const onSubtitlesTrackLoaded = () => {
            toast.show({
                type: 'success',
                title: t('PLAYER_SUBTITLES_LOADED'),
                message: t('PLAYER_SUBTITLES_LOADED_EMBEDDED'),
                timeout: 3000,
            });
        };

        const onExtraSubtitlesTrackLoaded = (track: SubtitleTrack) => {
            setLoadingExtraSubtitleId((id) => id === track.id ? null : id);
            if (autoSyncSelectedId.current === track.id) {
                autoSyncSelectedId.current = null;
                return;
            }

            toast.show({
                type: 'success',
                title: t('PLAYER_SUBTITLES_LOADED'),
                message: track.exclusive ?
                    t('PLAYER_SUBTITLES_LOADED_EXCLUSIVE')
                    :
                    track.local ?
                        t('PLAYER_SUBTITLES_LOADED_LOCAL')
                        :
                        t('PLAYER_SUBTITLES_LOADED_ORIGIN', { origin: track.origin }),
                timeout: 3000,
            });
        };

        const onSubtitleLoadError = ({ code, track }: { code: number, track?: SubtitleTrack }) => {
            if (code === EXTERNAL_SUBTITLE_LOAD_ERROR && track) {
                setLoadingExtraSubtitleId((id) => id === track.id ? null : id);
                setBrokenTracks((ids) => ids.filter((id) => id !== track.id).concat(track.id));
            }
        };

        const onExtraSubtitlesTrackAdded = (track: SubtitleTrack) => {
            if (track.local) {
                trackSelectionLocked.current = true;
                appliedTrack.current = { id: track.id, source: 'external' };
                setExtraSubtitlesTrack(track.id);
            }
        };

        video.events.on('subtitlesTrackLoaded', onSubtitlesTrackLoaded);
        video.events.on('extraSubtitlesTrackLoaded', onExtraSubtitlesTrackLoaded);
        video.events.on('extraSubtitlesTrackAdded', onExtraSubtitlesTrackAdded);
        video.events.on('error', onSubtitleLoadError);
        video.events.on('implementationChanged', applySubtitleStyle);

        return () => {
            video.events.off('subtitlesTrackLoaded', onSubtitlesTrackLoaded);
            video.events.off('extraSubtitlesTrackLoaded', onExtraSubtitlesTrackLoaded);
            video.events.off('extraSubtitlesTrackAdded', onExtraSubtitlesTrackAdded);
            video.events.off('error', onSubtitleLoadError);
            video.events.off('implementationChanged', applySubtitleStyle);
        };
    }, [applySubtitleStyle, setExtraSubtitlesTrack, t, toast, video.events]);

    useShortcut('subtitlesSize', useCallback((combo) => {
        combo === 1 ? updateSize(1) : updateSize(-1);
    }, [updateSize]), !menusOpen);

    useShortcut('toggleSubtitles', useCallback(() => {
        const subtitlesEnabled = video.state.selectedSubtitlesTrackId !== null ||
            video.state.selectedExtraSubtitlesTrackId !== null;

        if (subtitlesEnabled) {
            disableSubtitles();
            return;
        }

        const candidates = buildCandidates(player.streamState?.subtitleTrack, true, subtitlesLanguage, secondarySubtitlesLanguage);
        const bestCandidate = resolveBestCandidate(
            candidates,
            wholeTracks,
            fitTracks,
        );
        if (!bestCandidate) {
            trackSelectionLocked.current = false;
            appliedTrack.current = null;
            streamStateChanged({ subtitlesEnabled: true });
            return;
        }

        bestCandidate.source === 'embedded' ?
            selectEmbeddedTrack(bestCandidate.track)
            :
            selectExtraTrack(bestCandidate.track);
    }, [
        disableSubtitles,
        player.streamState,
        selectEmbeddedTrack,
        selectExtraTrack,
        subtitlesLanguage,
        secondarySubtitlesLanguage,
        streamStateChanged,
        fitTracks,
        wholeTracks,
        video.state.selectedExtraSubtitlesTrackId,
        video.state.selectedSubtitlesTrackId,
    ]), !menusOpen);

    useShortcut('subtitlesMenu', useCallback(() => {
        if (hasTracks) {
            toggleSubtitlesMenu();
        } else {
            closeMenus();
        }
    }, [closeMenus, hasTracks, toggleSubtitlesMenu]));

    const setSyncedDelay = useCallback((delay: number) => {
        if (manualDelayRef.current !== delay) changeDelay(delay);
    }, [changeDelay]);
    const selectSyncedTrack = useCallback((track: SubtitleTrack) => {
        selectExtraTrack(track);
        autoSyncSelectedId.current = track.id;
    }, [selectExtraTrack]);
    // The first one of a language is only a guess. Any other one was chosen, now or when this video was open before.
    const isChosen = useCallback((track: SubtitleTrack) => {
        return trackSelectionLocked.current || player.streamState?.subtitleTrack?.id === track.id;
    }, [player.streamState]);
    const isLeft = useCallback((track: SubtitleTrack) => appliedTrack.current === null ? trackSelectionLocked.current : appliedTrack.current.id !== track.id, []);
    const syncTracks = useMemo(() => rankedTracks.filter(({ id }) => (rankedAbout.get(id)?.grade ?? 0) < UNUSABLE_GRADE), [rankedTracks, rankedAbout]);
    const targetLanguage = selectedExtraTrack?.lang ?? subtitlesLanguage;
    const insideTrack = useMemo(() => {
        return subtitleTracks.find((track) => targetLanguage !== null && isSameLanguage(track, targetLanguage) && !isPart(track));
    }, [targetLanguage, subtitleTracks]);
    const { menu: autoSync, note: syncNote, offsetAt } = useSubtitleSync({
        video,
        stream: player.selected?.stream,
        ready: readyStream !== null && readyStream === video.state.stream && video.state.loaded === true,
        // Every language, because one can show the timing of another. One of a tool or of half a film shows nothing.
        tracks: syncTracks,
        target: selectedExtraTrack ??
            findTrackByLanguage(extraSubtitleTracks, subtitlesLanguage) ??
            findTrackByLanguage(extraSubtitleTracks, secondarySubtitlesLanguage),
        targetSelected: selectedExtraTrack !== undefined && loadingExtraSubtitleId === null && !brokenTracks.includes(selectedExtraTrack.id),
        embeddedSelected: video.state.selectedSubtitlesTrackId !== null,
        nothingSelected: selectedTrackId === null,
        manualDelay,
        isSameLanguage,
        isChosen,
        isLeft,
        onSelect: selectSyncedTrack,
        onDelay: setSyncedDelay,
        fits,
        onFits: addFits,
        inside: insideTrack,
        onInside: selectEmbeddedTrack,
        isCovered: menusOpen,
    });
    // What the sync moved and what the viewer adds to it are one number wherever a delay is shown or changed.
    const effectiveDelay = manualDelay + offsetAt(video.state.time);
    // Each move by hand, so the player can say where the delay is now, zero included.
    const delayMoves = useRef(0);
    // A key that is held keeps the function of the moment when it went down, and the timing can change meanwhile.
    const offsetAtRef = useRef(offsetAt);
    offsetAtRef.current = offsetAt;
    const changeEffectiveDelay = useCallback((delay: number) => {
        delayMoves.current += 1;
        // Who moves a subtitle by hand wants this one, and no better one takes its place.
        if (selectedTrackIdRef.current !== null) trackSelectionLocked.current = true;
        changeDelay(delay - offsetAtRef.current(videoRef.current.state.time));
    }, [changeDelay]);

    const finishSubtitleDelayHold = useCallback((applyStep: boolean) => {
        const hold = subtitleDelayHold.current;
        subtitleDelayInterval.cancel();
        subtitleDelayTimeout.cancel();
        subtitleDelayHold.current = null;

        if (applyStep && hold && !hold.repeated) {
            const delay = hold.value + hold.direction * SUBTITLES_DELAY_STEP_MS;
            changeEffectiveDelay(snapSubtitleDelay(delay, hold.direction));
        }
    }, [changeEffectiveDelay]);

    const startSubtitleDelayHold = useCallback((combo: number, key: string, repeat: boolean) => {
        if (repeat || subtitleDelayHold.current) return;

        const hold = {
            direction: combo === 1 ? 1 : -1,
            key: key.toUpperCase(),
            repeated: false,
            startedAt: performance.now(),
            stream: videoRef.current.state.stream,
            value: manualDelayRef.current + offsetAtRef.current(videoRef.current.state.time),
        };
        subtitleDelayHold.current = hold;

        subtitleDelayTimeout.start(() => subtitleDelayInterval.start(() => {
            if (subtitleDelayHold.current !== hold) return;
            if (videoRef.current.state.stream !== hold.stream) {
                finishSubtitleDelayHold(false);
                return;
            }

            hold.repeated = true;
            const multiplier = getSubtitleDelayStepMultiplier(performance.now() - hold.startedAt);
            const delay = hold.value + hold.direction * SUBTITLES_DELAY_STEP_MS * multiplier;
            hold.value = snapSubtitleDelay(delay, hold.direction);
            changeEffectiveDelay(hold.value);
        }));
    }, [changeEffectiveDelay, finishSubtitleDelayHold]);

    useEffect(() => {
        const onKeyUp = (event: KeyboardEvent) => {
            const key = subtitleDelayHold.current?.key;
            if (!key) return;

            const keys = getKeyboardShortcutKeys(event);
            if (keys.includes(`Key${key}`) || keys.includes(key)) {
                finishSubtitleDelayHold(true);
            }
        };

        document.addEventListener('keyup', onKeyUp);
        return () => document.removeEventListener('keyup', onKeyUp);
    }, [finishSubtitleDelayHold]);

    useEffect(() => {
        if (menusOpen || !routeFocused) finishSubtitleDelayHold(false);
    }, [finishSubtitleDelayHold, menusOpen, routeFocused]);

    // A key that is held moves the subtitle that was there when it went down, and no other one.
    const finishHoldRef = useRef(finishSubtitleDelayHold);
    finishHoldRef.current = finishSubtitleDelayHold;
    useEffect(() => () => finishHoldRef.current(false), [selectedTrackId]);

    useShortcut('subtitlesDelay', startSubtitleDelayHold, !menusOpen);

    const menuProps = useMemo(() => ({
        subtitlesLanguage,
        secondarySubtitlesLanguage,
        interfaceLanguage: settings.interfaceLanguage,
        subtitlesTracks: subtitleTracks,
        selectedSubtitlesTrackId: video.state.selectedSubtitlesTrackId,
        subtitlesOffset: video.state.subtitlesOffset,
        subtitlesSize: video.state.subtitlesSize,
        extraSubtitlesTracks: extraSubtitleTracks,
        subtitlesAbout: rankedAbout,
        selectedExtraSubtitlesTrackId: video.state.selectedExtraSubtitlesTrackId,
        extraSubtitlesOffset: video.state.extraSubtitlesOffset,
        extraSubtitlesDelay: video.state.selectedExtraSubtitlesTrackId === null ? null : effectiveDelay,
        extraSubtitlesSize: video.state.extraSubtitlesSize,
        assSubtitlesStylingActive: video.state.assSubtitlesStylingActive,
        liveSync,
        onSubtitlesTrackSelected: selectEmbeddedTrack,
        onExtraSubtitlesTrackSelected: selectExtraTrack,
        onSubtitlesOffsetChanged: changeOffset,
        onSubtitlesSizeChanged: changeSize,
        onExtraSubtitlesOffsetChanged: changeOffset,
        onExtraSubtitlesDelayChanged: changeEffectiveDelay,
        onExtraSubtitlesSizeChanged: changeSize,
        onOpenLiveSync: openLiveSync,
        autoSync,
    }), [
        autoSync,
        changeEffectiveDelay,
        changeOffset,
        changeSize,
        effectiveDelay,
        extraSubtitleTracks,
        openLiveSync,
        rankedAbout,
        selectEmbeddedTrack,
        selectExtraTrack,
        settings.interfaceLanguage,
        subtitlesLanguage,
        secondarySubtitlesLanguage,
        liveSync,
        video.state.extraSubtitlesOffset,
        video.state.extraSubtitlesSize,
        video.state.assSubtitlesStylingActive,
        video.state.selectedExtraSubtitlesTrackId,
        video.state.selectedSubtitlesTrackId,
        video.state.subtitlesOffset,
        video.state.subtitlesSize,
        subtitleTracks,
    ]);

    const liveSyncMenuProps = useMemo(() => ({
        subtitles: video.state.extraSubtitlesPreview,
        // The lines have the times that the sync gave them, so its part of the delay does not count for them.
        offsetAt,
        delay: manualDelay,
        onDelayChanged: changeEffectiveDelay,
    }), [offsetAt, changeEffectiveDelay, manualDelay, video.state.extraSubtitlesPreview]);

    return {
        streamSubtitles,
        allSubtitleTracks: allTracks,
        extraSubtitleTracks,
        selectedExtraSubtitleTrackId: video.state.selectedExtraSubtitlesTrackId,
        syncNote,
        subtitlesMenuProps: menuProps,
        liveSyncMenuProps,
        subtitlesLoading: loadingExtraSubtitleId !== null,
        subtitlesDelay: effectiveDelay,
        delayMoves: delayMoves.current,
    };
};

export default useSubtitles;
