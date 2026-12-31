// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlatform } from 'stremio/common';
import { useExtra } from 'stremio/common/PlayerExtras';
import { keepPictures, keptPictures, keyOf, nextAhead, nextSweep, type Pictures } from './seekPreviewPictures';

// What the desktop app answers, from `seek_preview.rs`. `time` is in seconds.
type Answer = {
    time: number,
    video: number,
    image: string | null,
};

// The video is split into this many steps, each with one picture, so a small move of the mouse shows the same
// picture at once and every picture is made only once.
const STEPS = 200;
const SHORTEST_STEP = 5;
// The mouse rests this long before a picture is made, so passing over the bar costs nothing.
const REST = 90;
// While a picture is made, one this many steps away stands in for it.
const NEAREST = 2;
// A source that gives no picture this many times in a row is left alone for a while. It may need a password, or it is
// only busy with the film.
const MOST_FAILURES = 3;
const FAILURES_REST = 60000;
// Pictures that nobody waits for come slowly: every one of them asks the server of the video, and some servers count
// that. Those around the mouse come sooner than those for the rest of the bar.
const AHEAD_INTERVAL = 4000;
const SWEEP_INTERVAL = 12000;
// So long after the video opened or jumped, and after such a picture failed. Every failure in a row doubles it.
const AHEAD_WAIT = 20000;
const LONGEST_AHEAD_REST = 300000;

// undefined: no picture yet. null: this video can have none.
export type SeekPreview = {
    available: boolean,
    pictureAt: (time: number) => string | null | undefined,
    // The picture of the place itself is still on its way.
    loadingAt: (time: number) => boolean,
    // `null` when the mouse left the bar.
    ask: (time: number | null) => void,
};

type Ahead = {
    loaded: boolean,
    blocked: boolean,
    lastSeekEnd: number,
};

// The streaming server fetches the pieces of a torrent for the place that plays; the pictures would take them first.
const isTorrent = (stream: unknown) => typeof stream === 'object' && stream !== null && typeof (stream as { infoHash?: unknown }).infoHash === 'string';

let opened = 0;

// Small pictures of the video for the seek bar, made by the desktop app. `duration` is in milliseconds.
const useSeekPreview = (stream: unknown, duration: number | null, seekable: boolean, { loaded, blocked, lastSeekEnd }: Ahead): SeekPreview => {
    const { shell } = usePlatform();
    const { on, off, send } = shell;
    const wanted = useExtra('seekPictures');
    const [failures, setFailures] = useState(0);
    const available = wanted && shell.active && shell.capabilities.seekPreview && seekable && duration !== null && duration > 0 &&
        !isTorrent(stream) && failures < MOST_FAILURES;
    const step = Math.max(SHORTEST_STEP, (duration ?? 0) / 1000 / STEPS);
    const last = Math.floor((duration ?? 0) / 1000 / step);
    const key = keyOf(stream, step);
    const [pictures, setPictures] = useState<Pictures>(() => new Map());
    // The same pictures, for the answers that come between two renders.
    const known = useRef<Pictures>(pictures);
    const video = useRef(0);
    const waiting = useRef<number | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const aheadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const openedAt = useRef(0);
    const lastAhead = useRef(-Infinity);
    // Whether the picture on its way is one that nobody waits for, and how long these rest after they failed.
    const aheadAsked = useRef(false);
    const aheadRest = useRef(0);
    const aheadNotBefore = useRef(-Infinity);
    // The step that the timer waits for. A move inside the same step lets it go on.
    const planned = useRef<number | null>(null);
    // The step under the mouse, and the way that the mouse moved last: 1 to the end, -1 to the start.
    const hovered = useRef<number | null>(null);
    const way = useRef(1);

    // Another video, or another source of it, has other pictures.
    useEffect(() => {
        video.current = ++opened;
        waiting.current = null;
        planned.current = null;
        hovered.current = null;
        aheadRest.current = 0;
        aheadNotBefore.current = -Infinity;
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
        known.current = keptPictures(key);
        setPictures(known.current);
        setFailures(0);
    }, [stream, step, key]);

    // One more try after the rest, and another rest if that fails too.
    useEffect(() => {
        if (failures < MOST_FAILURES) return;
        const rest = setTimeout(() => setFailures(MOST_FAILURES - 1), FAILURES_REST);
        return () => clearTimeout(rest);
    }, [failures]);

    // Nothing is on its way once the pictures are off: its answer would find nobody.
    useEffect(() => {
        if (available) return;
        waiting.current = null;
        planned.current = null;
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
    }, [available]);

    useEffect(() => {
        if (loaded) openedAt.current = performance.now();
    }, [stream, loaded]);

    // One picture at a time, when no other is on its way: the next one ahead of the mouse, or else one for the rest of
    // the bar. The app makes these only while the video has what it needs, and drops them for any other wish.
    const askAhead = useCallback(() => {
        if (!available || !loaded || blocked || waiting.current !== null || timer.current !== null || aheadTimer.current !== null) return;

        const interval = hovered.current !== null ? AHEAD_INTERVAL : SWEEP_INTERVAL;
        const next = Math.max(openedAt.current + AHEAD_WAIT, lastSeekEnd + AHEAD_WAIT, lastAhead.current + interval, aheadNotBefore.current);
        aheadTimer.current = setTimeout(() => {
            aheadTimer.current = null;
            if (waiting.current !== null || timer.current !== null) return;

            const index = (hovered.current !== null ? nextAhead(hovered.current, way.current, last, known.current) : null) ??
                nextSweep(last, known.current);
            if (index === null) return;
            lastAhead.current = performance.now();
            waiting.current = index;
            aheadAsked.current = true;
            send('mpv-seek-preview', { time: index * step, video: video.current, ahead: true });
        }, Math.max(0, Math.ceil(next - performance.now())));
    }, [available, loaded, blocked, lastSeekEnd, last, step, send]);

    useEffect(() => {
        if (!available) return;

        const onAnswer = ({ time, video: answered, image }: Answer) => {
            if (answered !== video.current) return;
            const index = Math.round(time / step);
            const wasAhead = waiting.current === index && aheadAsked.current;
            if (waiting.current === index) waiting.current = null;
            // The same place can be asked for twice. The picture that came stays, whatever the other answer says.
            known.current = new Map(known.current).set(index, image ?? known.current.get(index) ?? null);
            keepPictures(key, known.current);
            setPictures(known.current);
            if (wasAhead) {
                // Such a picture can fail only because the video needed the network. It says little about the source, so
                // the mouse still gets its pictures, and the others go on later.
                aheadRest.current = image === null ? Math.min(Math.max(aheadRest.current * 2, AHEAD_WAIT), LONGEST_AHEAD_REST) : 0;
                aheadNotBefore.current = performance.now() + aheadRest.current;
                if (image !== null) setFailures(0);
            } else {
                setFailures((failures) => image === null ? failures + 1 : 0);
            }
            askAhead();
        };
        on('seek-preview', onAnswer);
        return () => off('seek-preview', onAnswer);
    }, [available, step, key, askAhead, on, off]);

    useEffect(() => {
        askAhead();
        return () => {
            if (aheadTimer.current !== null) clearTimeout(aheadTimer.current);
            aheadTimer.current = null;
        };
    }, [stream, askAhead]);

    useEffect(() => () => {
        if (timer.current !== null) clearTimeout(timer.current);
    }, []);

    const ask = useCallback((time: number | null) => {
        const index = available && time !== null ? Math.round(time / 1000 / step) : null;
        if (index !== null && hovered.current !== null && index !== hovered.current) way.current = index > hovered.current ? 1 : -1;
        if ((index === null) !== (hovered.current === null) && aheadTimer.current !== null) {
            // The next one ahead comes sooner or later than it was planned.
            clearTimeout(aheadTimer.current);
            aheadTimer.current = null;
        }
        hovered.current = index;
        if (index !== null && index === planned.current) return;
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
        planned.current = null;
        if (index === null) {
            askAhead();
            return;
        }
        // One that was asked for ahead waits until the video needs nothing, and the mouse does not.
        if (waiting.current === index && !aheadAsked.current) return;
        // One that failed is tried again when the mouse comes back to it.
        if (typeof known.current.get(index) === 'string') {
            askAhead();
            return;
        }

        planned.current = index;
        timer.current = setTimeout(() => {
            timer.current = null;
            planned.current = null;
            // The one that was asked for ahead came just now.
            if (typeof known.current.get(index) === 'string') {
                askAhead();
                return;
            }
            if (known.current.has(index)) {
                known.current = new Map(known.current);
                known.current.delete(index);
                setPictures(known.current);
            }
            // The app makes only the last picture that it was asked for, so this one replaces the one before.
            waiting.current = index;
            aheadAsked.current = false;
            send('mpv-seek-preview', { time: index * step, video: video.current, ahead: false });
        }, REST);
    }, [available, step, askAhead, send]);

    const pictureAt = useCallback((time: number) => {
        if (!available) return null;

        const index = Math.round(time / 1000 / step);
        for (let distance = 0; distance <= NEAREST; distance++) {
            const near = pictures.get(index - distance) ?? pictures.get(index + distance);
            if (typeof near === 'string') return near;
        }
        return pictures.get(index);
    }, [available, step, pictures]);

    const loadingAt = useCallback((time: number) => {
        return available && !pictures.has(Math.round(time / 1000 / step));
    }, [available, step, pictures]);

    return { available, pictureAt, loadingAt, ask };
};

export default useSeekPreview;
