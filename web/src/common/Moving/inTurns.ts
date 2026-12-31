// Copyright (C) 2026 The Noir Authors

const AT_ONCE = 8;

// Does the same work for all of them, a few at a time, and gives the answers in the order of the questions.
export const inTurns = async <T, R>(all: T[], work: (one: T) => Promise<R>): Promise<R[]> => {
    const answers = new Array<R>(all.length);
    const waiting = all.map((_one, index) => index);
    const next = async () => {
        for (let index = waiting.shift(); index !== undefined; index = waiting.shift()) answers[index] = await work(all[index]);
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
    return answers;
};
