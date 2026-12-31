// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { isBadText, readText, type TextFacts } from 'stremio/common/Subtitles';
import { loadLines, NO_LINES } from 'stremio/common/SubtitleSync';
import type { SubtitleTrack } from './useSubtitles.types';

type Args = {
    stream: unknown,
    // In milliseconds, as the player counts.
    duration: number | null,
    // Subtitles are looked into only while the film runs well, because it comes first.
    isRunning: boolean,
    // The subtitles of one language that can be used, the best first. What is found out here changes them again.
    language: string | null,
    count: number,
    tracksRef: RefObject<SubtitleTrack[]>,
};

// The film has started by then, and the first subtitle is there.
const START_AFTER = 6 * 1000;
const PATIENCE = 10 * 1000;
// Five good ones are enough for the list, and no server is asked for more than a few files.
const ENOUGH = 5;
const MOST = 8;
// A server that failed so often is left alone.
const MOST_FAILURES = 2;

const NOTHING: Record<string, TextFacts | null> = {};

// The subtitles that hold only a part of the film, or words that nobody can read. No name says that, so the best few are
// opened, one after the other. By their ids: whether nobody would want them.
const useCheckedSubtitles = ({ stream, duration, isRunning, language, count, tracksRef }: Args): Record<string, boolean> => {
    // What was read holds for one video, and so does which servers failed.
    const [{ of, facts: read }, setFacts] = useState<{ of: unknown, facts: Record<string, TextFacts | null> }>({ of: null, facts: NOTHING });
    const facts = of === stream ? read : NOTHING;
    const failed = useRef<{ of: unknown, origins: Map<string | undefined, number> }>({ of: null, origins: new Map() });

    const bad = useMemo(() => {
        const read = Object.keys(facts).filter((id) => facts[id] !== null);
        return read.filter((id) => {
            const others = read.filter((other) => other !== id && other.split('\n')[0] === id.split('\n')[0]);
            return isBadText(facts[id]!, others.map((other) => facts[other]!), duration === null ? null : duration / 1000);
        });
    }, [facts, duration]);
    const badRef = useRef(bad);
    badRef.current = bad;

    const isReady = isRunning && stream !== null && language !== null && count > 0;
    const isKnown = duration !== null;
    useEffect(() => {
        if (!isReady || !isKnown) return;
        let isOver = false;
        if (failed.current.of !== stream) failed.current = { of: stream, origins: new Map() };
        const failures = failed.current.origins;
        const keyOf = ({ id }: SubtitleTrack) => `${language}\n${id}`;
        const known = { ...facts };

        const findNext = () => {
            const own = (tracksRef.current ?? []).filter(({ url }) => url);
            const opened = Object.keys(known).filter((key) => key.startsWith(`${language}\n`));
            const good = opened.filter((key) => known[key] !== null && !badRef.current.includes(key));
            if (opened.length >= MOST || good.length >= ENOUGH) return undefined;
            return own.find((track) => !(keyOf(track) in known) && (failures.get(track.origin) ?? 0) < MOST_FAILURES);
        };
        const check = async () => {
            for (let track = findNext(); track !== undefined && !isOver; track = findNext()) {
                const key = keyOf(track);
                try {
                    known[key] = readText(await loadLines(track, PATIENCE), language);
                } catch (error) {
                    const isEmpty = error instanceof Error && error.message === NO_LINES;
                    // Its server can have a bad day, and that says nothing about the subtitle.
                    known[key] = isEmpty ? readText([], language) : null;
                    if (!isEmpty) failures.set(track.origin, (failures.get(track.origin) ?? 0) + 1);
                }
                if (isOver) return;
                setFacts((last) => ({ of: stream, facts: { ...(last.of === stream ? last.facts : NOTHING), [key]: known[key] } }));
                // The list is new after this.
                await new Promise((resolve) => setTimeout(resolve));
            }
        };
        const timeout = setTimeout(check, START_AFTER);
        return () => {
            isOver = true;
            clearTimeout(timeout);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- what was read already is only looked up
    }, [isReady, isKnown, stream, language, count]);

    return useMemo(() => {
        const read = Object.keys(facts).filter((key) => facts[key] !== null);
        return Object.fromEntries(read.map((key) => [key.slice(key.indexOf('\n') + 1), bad.includes(key)]));
    }, [facts, bad]);
};

export default useCheckedSubtitles;
