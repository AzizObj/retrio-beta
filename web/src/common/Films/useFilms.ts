// Copyright (C) 2026 The Noir Authors

import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useCore } from 'stremio/core';
import useModelState from 'stremio/common/useModelState';
import { askEngine, forgetEngine, getAddress, getLastAddress, isAskedAnew, saveAddress } from './engine';
import type { Asked } from './engine';
import useEngine from './useEngine';

// The app knows the address of the engine before the engine listens there.
const TRIES = 10;
const PAUSE = 1000;
// A slow computer needs longer than that, and then the films still come.
const LONG_PAUSE = 5 * 1000;

const map = ({ baseUrl }: StreamingServer) => ({ baseUrl });

// Tells the core where films come from, and it waits with every question about them until then. The number it returns goes up
// when the person gives a key, removes it or picks another language, and when an engine is there after all: the pages that
// are open have to be asked for again then.
const useFilms = (language: string) => {
    const core = useCore();
    const { baseUrl } = useModelState({ model: 'streaming_server', action: null, map }) as { baseUrl: string | null };
    const engine = useEngine();
    const isWatching = useLocation().pathname.startsWith('/player/');
    const [round, setRound] = useState(0);
    const [isDue, setIsDue] = useState(false);
    // Whether it is known by now if there is an engine with films.
    const [isSettled, setIsSettled] = useState(false);
    // What the core knows. Undefined as long as it only has the address of the last time.
    const told = useRef<string | null | undefined>(undefined);
    const shown = useRef<Asked | null>(null);

    useEffect(() => {
        // Another engine gets as much time to start as the first one.
        setIsSettled(false);
        if (baseUrl === null) {
            askEngine(null);
            // A server that never comes up tells no address at all.
            const timeout = setTimeout(() => setIsSettled(true), TRIES * PAUSE);
            return () => clearTimeout(timeout);
        }

        let tries = 0;
        let timeout: ReturnType<typeof setTimeout>;
        let current = true;
        const ask = () => askEngine(baseUrl).then((isAnswered) => {
            if (!current) return;
            tries += 1;
            if (isAnswered || tries === TRIES) setIsSettled(true);
            if (!isAnswered) timeout = setTimeout(ask, tries < TRIES ? PAUSE : LONG_PAUSE);
        });
        ask();
        return () => {
            current = false;
            clearTimeout(timeout);
        };
    }, [baseUrl]);

    useEffect(() => {
        if (engine === null) {
            if (isSettled && told.current !== null) {
                told.current = null;
                // The address of the last time may belong to another program now.
                saveAddress(null);
                core.transport.setFilms(null).catch((error) => console.error('Films', error));
            }
            return;
        }

        let current = true;
        const next = getAddress(language);
        core.transport.setFilms(next).then((isSet) => {
            if (!current) return;
            // The ready-made core has no such thing.
            if (typeof isSet !== 'boolean') return forgetEngine();

            const address = isSet ? next : null;
            const now = { language, ready: engine.ready, refused: engine.refused };
            // The core asks again by itself what still waits for an answer, but not what it was told that nobody has.
            const isBack = told.current === null && address !== null;
            // The first page can have come from the address of the last time, in the language that somebody else had then.
            const last = getLastAddress();
            const isOther = told.current === undefined && address !== null && last !== null && last !== address;
            if (isBack || isOther || isAskedAnew(shown.current, now)) setIsDue(true);
            told.current = address;
            shown.current = now;
            saveAddress(address);
        }).catch((error) => console.error('Films', error));
        return () => {
            current = false;
        };
    }, [core.transport, engine, language, isSettled]);

    // Another language can come from another device in the middle of a film. The pages behind it wait for its end.
    useEffect(() => {
        if (!isDue || isWatching) return;
        setIsDue(false);
        setRound((count) => count + 1);
    }, [isDue, isWatching]);

    return round;
};

export default useFilms;
