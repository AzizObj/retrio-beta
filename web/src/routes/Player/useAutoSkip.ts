// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef, useState } from 'react';
import { useExtra } from 'stremio/common/PlayerExtras';
import { follow, getJump, hasLeft, START, type Jump } from './autoSkip';
import type { Part } from './parts';
import type { PlaybackClock } from './playbackClock';

// The way back is offered for so long.
const OFFER_TIME = 8 * 1000;
// So long after a skip the player can still tell where it was before, or land beside the place.
const SETTLE_TIME = 1500;

// Skips the recap and the intro for a person who asked for it, and offers the way back.
const useAutoSkip = (parts: Part[], clock: PlaybackClock, covered: boolean, onSeekRequested: (time: number) => void) => {
    const wanted = useExtra('autoSkip');
    const course = useRef(START);
    const settledAt = useRef(0);
    // The parts of a video that is closed stay here until the next one has its own.
    const closed = useRef<Part[] | null>(null);
    const [skipped, setSkipped] = useState<Jump | null>(null);
    const args = useRef({ parts, skipped, isFree: false, onSeekRequested });
    args.current = { parts, skipped, isFree: wanted && !covered, onSeekRequested };

    useEffect(() => clock.subscribeTime(() => {
        const { parts, skipped, isFree, onSeekRequested } = args.current;
        const before = course.current;
        course.current = follow(before, clock.time());
        if (course.current.time === null) {
            closed.current = parts;
            setSkipped(null);
        }
        if (performance.now() < settledAt.current) return;
        if (skipped !== null && hasLeft(skipped, before, course.current)) setSkipped(null);

        const jump = isFree && parts !== closed.current ? getJump(parts, course.current) : null;
        if (jump === null) return;
        course.current = { ...course.current, landed: jump.to };
        settledAt.current = performance.now() + SETTLE_TIME;
        // One button takes back a recap and the intro soon after it.
        setSkipped(skipped === null ? jump : { ...skipped, to: jump.to });
        onSeekRequested(jump.to);
    }), [clock]);

    useEffect(() => {
        if (skipped === null) return;
        const timeout = setTimeout(() => setSkipped(null), OFFER_TIME);
        return () => clearTimeout(timeout);
    }, [skipped]);

    return {
        skipped: covered ? null : skipped,
        close: useCallback(() => setSkipped(null), []),
        goBack: useCallback(() => {
            if (skipped === null) return;
            setSkipped(null);
            course.current = { ...course.current, kept: skipped.to };
            args.current.onSeekRequested(skipped.from);
        }, [skipped]),
    };
};

export default useAutoSkip;
