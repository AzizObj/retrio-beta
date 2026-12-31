// Copyright (C) 2026 The Noir Authors

// Nothing at first, "set" once the languages are chosen for the person, and "done" when the question is answered.
const STORAGE_KEY = 'first-start';

type Profile = { auth: unknown, addons: { flags: { official?: boolean } }[] };

// The app opens in English with Arabic subtitles, whatever language Windows has.
export const FIRST_LANGUAGES = { interfaceLanguage: 'en-US', subtitlesLanguage: 'ara' };

// What was written while the app is open. Without room on the disk the question would never let go.
let written: 'set' | 'done' | null = null;

const read = () => written ?? localStorage.getItem(STORAGE_KEY);

const write = (state: 'set' | 'done') => {
    written = state;
    try {
        localStorage.setItem(STORAGE_KEY, state);
    } catch (error) {
        // Then it comes once more the next time, and nothing else is wrong.
        console.error(error);
    }
};

// Whoever has an account or an add-on of their own knows the app already. They are not asked later either, when they
// sign out and have neither any more.
export const isFirstStart = ({ auth, addons }: Profile) => {
    if (read() === 'done') return false;
    if (auth === null && addons.every(({ flags }) => flags.official === true)) return true;
    write('done');
    return false;
};

export const finishFirstStart = () => write('done');

export const areLanguagesSet = () => read() !== null;

export const keepLanguages = () => {
    if (read() === null) write('set');
};
