// Copyright (C) 2026 The Noir Authors

const STORAGE_KEY = 'crashed-at';
const SOON = 5 * 60 * 1000;

// Something that is kept may be the reason when the app fails again right after it was opened anew.
export const isAgain = (now = Date.now()) => {
    try {
        const before = Number(sessionStorage.getItem(STORAGE_KEY) ?? NaN);
        sessionStorage.setItem(STORAGE_KEY, String(now));
        return Math.abs(now - before) < SOON;
    } catch (_e) {
        return true;
    }
};
