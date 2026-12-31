// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { WatchSession } from './watchSession';

type SourceError = {
    code?: number,
    message: string,
};

// A source that stops again this soon has more than a short break in the connection.
const RETRY_DISTANCE = 30 * 1000;

// When the source stops in the middle of the video, the player loads it again from the same second, and then goes on with
// a new link, if there is one. The person only sees an error when that does not help.
const useSourceRecovery = (session: WatchSession, renewLink: (signal: AbortSignal) => Promise<boolean>) => {
    const [error, setError] = useState<SourceError | null>(null);
    // Every new number loads the video again.
    const [attempt, retry] = useReducer((count: number) => count + 1, 0);
    const lastStop = useRef<{ session: WatchSession, time: number } | null>(null);
    // The question for a new link, until there is an answer.
    const question = useRef<AbortController | null>(null);

    const clearError = useCallback(() => setError(null), []);

    const onSourceFailed = useCallback((error: SourceError) => {
        if (question.current !== null) return;
        const time = session.getTime();
        const isRepeated = lastStop.current?.session === session && Math.abs(time - lastStop.current.time) < RETRY_DISTANCE;
        lastStop.current = { session, time };
        if (session.hasPlayed() && !isRepeated) {
            retry();
            return;
        }
        question.current = new AbortController();
        const { signal } = question.current;
        renewLink(signal).catch(() => false).then((isRenewed) => {
            if (isRenewed || signal.aborted) return;
            question.current = null;
            setError(error);
        });
    }, [session, renewLink]);

    // A new link has a new session.
    useEffect(() => {
        return () => {
            question.current?.abort();
            question.current = null;
        };
    }, [session]);

    useEffect(() => {
        if (error !== null) {
            window.addEventListener('online', retry);
            return () => window.removeEventListener('online', retry);
        }
    }, [error]);

    return { error, attempt, retry, clearError, onSourceFailed };
};

export default useSourceRecovery;
