// Copyright (C) 2026 The Noir Authors

type CoreError = { type?: string, code?: number };

// The numbers of the core for what goes wrong with an add-on or with the storage.
const PLAIN: Record<string, Record<number, string>> = {
    Env: {
        1: 'PLAIN_NO_ANSWER',
        2: 'PLAIN_BAD_ANSWER',
        3: 'PLAIN_BAD_ANSWER',
        8: 'PLAIN_NO_ROOM',
    },
    Other: {
        3: 'PLAIN_HAVE_IT',
        5: 'PLAIN_PROTECTED',
        6: 'PLAIN_NEEDS_SETUP',
    },
};

// The key of a text that anybody understands. What the core says itself is for programmers, and can quote a link with a
// key in it, so it only goes to the console.
const getPlainError = ({ type, code }: CoreError): string | null => PLAIN[type ?? '']?.[code ?? 0] ?? null;

export default getPlainError;
