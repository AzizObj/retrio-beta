// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import useEngine from '../Films/useEngine';
import { createConnection, type Account, type Question } from './connection';

export type Connection<T extends Account> = {
    account: T | null,
    isBusy: boolean,
    hasFailed: boolean,
    connect: () => void,
    leave: () => void,
};

// While the person types the code, and otherwise.
const SOON = 2 * 1000;
const LATER = 15 * 1000;

const useAccount = <T extends Account>(ask: (what: Question) => Promise<T | null>, known: T | null = null): Connection<T> => {
    const base = useEngine()?.base ?? null;
    // Nothing that is known about one engine or one person is right about another.
    const connection = useMemo(() => createConnection(ask, base === null ? null : known), [ask, base]);
    const { account, isBusy, hasFailed } = useSyncExternalStore(connection.subscribe, connection.getState);

    const isWaiting = account?.state === 'waiting';
    useEffect(() => {
        if (base === null) return;
        connection.look();
        const timer = setInterval(connection.look, isWaiting ? SOON : LATER);
        return () => clearInterval(timer);
    }, [base, connection, isWaiting]);

    return { account, isBusy, hasFailed, connect: connection.connect, leave: connection.leave };
};

export default useAccount;
