// Copyright (C) 2026 The Noir Authors

// An account at a website that the engine keeps. The page only hears how it stands, never what opens it.
export type Account = {
    // It was connected and the site says no now: "again". There is no account to offer: "none".
    state: 'off' | 'waiting' | 'on' | 'again' | 'none',
    name?: string,
    // What the person types at the site, and where.
    code?: string,
    url?: string,
};

export type Question = '' | '/connect' | '/leave';

type State<T extends Account> = {
    account: T | null,
    isBusy: boolean,
    // The last thing that the person asked for did not work.
    hasFailed: boolean,
};

// Ask gives null when nobody answers, and with an engine that does not know the site.
export const createConnection = <T extends Account>(ask: (what: Question) => Promise<T | null>, known: T | null) => {
    let state: State<T> = { account: known, isBusy: false, hasFailed: false };
    // An answer counts only when nobody asked anything after it.
    let asked = 0;
    const listeners = new Set<() => void>();

    const put = (next: State<T>) => {
        if (JSON.stringify(next) === JSON.stringify(state)) return;
        state = next;
        listeners.forEach((listener) => listener());
    };

    const change = async (what: Question) => {
        if (state.isBusy) return;
        const question = ++asked;
        put({ ...state, isBusy: true, hasFailed: false });
        const answer = await ask(what);
        // A question that fails says nothing about the connection.
        if (question === asked) put({ account: answer ?? state.account, isBusy: false, hasFailed: answer === null });
    };

    return {
        getState: () => state,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        look: async () => {
            // The person waits for the answer to their press, and nothing may take its place.
            if (state.isBusy) return;
            const question = ++asked;
            const answer = await ask('');
            if (question !== asked || answer === null) return;
            put({ ...state, account: answer, hasFailed: state.hasFailed && answer.state === state.account?.state });
        },
        connect: () => change('/connect'),
        leave: () => change('/leave'),
    };
};
