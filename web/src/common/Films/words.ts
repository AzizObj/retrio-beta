// Copyright (C) 2026 The Noir Authors

import { room } from 'stremio/common/People';
import { getEngine, subscribeToEngine } from './engine';

// What films are called in the language of the viewer, their posters with that name on them, and what they are about. All of it
// is only shown: the library, the account and the add-ons keep the English one, so the choice can change at any time and
// nothing is lost. The English ones are for a title that was saved without a poster, or with the address of an old one.

type Language = 'ar' | 'en';
type Title = { id: string, type: string, language?: Language };
type Words = { name: string | null, poster: string | null, text: string | null };

const STORAGE_KEY = 'films-names';
const OWN = 'own';

const KINDS = ['movie', 'series'];
const LANGUAGES: Language[] = ['ar', 'en'];
const IMDB_ID = /^tt\d{5,10}$/;
const PICTURE = /^https:\/\/image\.tmdb\.org\/t\/p\/\w+\/[\w.-]+$/;
// A page asks for all of its titles at once, and the engine takes so many of them.
const PAUSE = 50;
const MOST = 60;
// TMDB did not tell of some of them in time. The engine keeps what came later, so they are asked for once more, when it no
// longer leaves TMDB alone because of a trouble (20 seconds). A trouble that lasts gets a few more questions, further apart.
const AGAIN = [25, 75, 225, 675].map((seconds) => seconds * 1000);
// A title that has nothing in that language may have something later, so a page asks again, but not at every turn.
const REST = 30 * 60 * 1000;
// A poster that another one takes the place of a moment later is a flicker, so a card waits for the answer. The engine has it at
// once, except for a title that nobody saw before: then the card shows what it has.
const PATIENCE = 1200;
// At the start of the app the engine itself is still on its way.
const START = 3000;

const listeners = new Set<() => void>();
// By language and title, and so is what follows.
const words = new Map<string, Words>();
const toKey = (id: string, language: Language = 'ar') => `${language}/${id}`;
// The titles that no card waits for: the answer is here, or it took too long.
const settled = new Set<string>();
let isStarting = true;
// How many times each title was asked for, and until when nobody asks again.
const asked = new Map<string, { times: number, until: number }>();
// Those that nobody told anything about, because TMDB is away or does not take the key.
const missed = new Map<string, Required<Title>>();
let waiting: Required<Title>[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

let version = 0;

const tell = () => {
    version++;
    listeners.forEach((listener) => listener());
};

// It is another one whenever something changed.
export const getVersion = () => version;

export const subscribeToNames = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const areNamesOwn = () => room.getItem(STORAGE_KEY) === OWN;

export const setNamesOwn = (isOwn: boolean) => {
    if (isOwn) room.setItem(STORAGE_KEY, OWN);
    else room.removeItem(STORAGE_KEY);
    tell();
};

const isKnown = ({ id, type }: Title) => IMDB_ID.test(id) && KINDS.includes(type);

export const getOwnName = (id: string) => words.get(toKey(id))?.name ?? null;
export const getOwnPoster = (id: string) => words.get(toKey(id))?.poster ?? null;
export const getOwnText = (id: string) => words.get(toKey(id))?.text ?? null;
export const getEnglishPoster = (id: string) => words.get(toKey(id, 'en'))?.poster ?? null;

// The answer about this title may come any moment.
export const isAwaited = (title: Title) => isKnown(title) && !settled.has(toKey(title.id, title.language));

export const isEngineAwaited = () => isStarting;

setTimeout(() => {
    isStarting = false;
    tell();
}, START);

const settle = (keys: string[], isNews: boolean) => {
    const waited = keys.filter((key) => !settled.has(key));
    waited.forEach((key) => settled.add(key));
    if (isNews || waited.length > 0) tell();
};

const readText = (text: unknown) => typeof text === 'string' && text !== '' ? text : null;
const readPicture = (url: unknown) => typeof url === 'string' && PICTURE.test(url) ? url : null;

const askFor = async (language: Language, kind: string, ids: string[]) => {
    const engine = getEngine();
    const keys = ids.map((id) => toKey(id, language));
    if (engine === null || !engine.ready || engine.refused) {
        keys.forEach((key) => asked.delete(key));
        return;
    }

    const patience = setTimeout(() => settle(keys, false), PATIENCE);
    let isNews = false;
    let left = ids;
    try {
        const response = await fetch(new URL(`/films/${language}/names/${kind}/${ids.join(',')}.json`, engine.base).href);
        if (!response.ok) throw new Error(`Status ${response.status}`);
        const { names, posters, texts, missed } = await response.json();
        left = Array.isArray(missed) ? ids.filter((id) => missed.includes(id)) : [];
        const found = ids
            .map((id): [string, Words] => [id, { name: readText(names?.[id]), poster: readPicture(posters?.[id]), text: readText(texts?.[id]) }])
            .filter(([, { name, poster, text }]) => name !== null || poster !== null || text !== null);
        found.forEach(([id, own]) => words.set(toKey(id, language), own));
        isNews = found.length > 0;
    } catch {
        // The title stays as it is.
    }
    clearTimeout(patience);
    settle(keys, isNews);
    left.forEach((id) => {
        const key = toKey(id, language);
        const times = asked.get(key)?.times ?? 1;
        const pause = AGAIN[times - 1];
        missed.set(key, { id, type: kind, language });
        // The next page that shows it asks again, and does not wait half an hour.
        asked.set(key, { times, until: Date.now() + AGAIN[0] });
        if (pause === undefined) return;
        setTimeout(() => {
            const title = missed.get(key);
            if (title !== undefined && asked.get(key)?.times === times) wantWords(title, true);
        }, pause);
    });
};

// TMDB can be reached again, or has a key that it takes. The cards that are on the page do not ask by themselves.
const askAgain = () => {
    const engine = getEngine();
    if (engine === null || !engine.ready || engine.refused) return;
    const titles = Array.from(missed.entries());
    missed.clear();
    titles.forEach(([key, title]) => {
        asked.delete(key);
        wantWords(title);
    });
};
subscribeToEngine(askAgain);
globalThis.addEventListener?.('online', askAgain);

const askForAll = () => {
    const titles = waiting;
    waiting = [];
    timer = null;
    for (const asked of LANGUAGES) for (const kind of KINDS) {
        const ids = titles.filter(({ type, language }) => type === kind && language === asked).map(({ id }) => id);
        for (let first = 0; first < ids.length; first += MOST) askFor(asked, kind, ids.slice(first, first + MOST));
    }
};

export const wantWords = ({ id, type, language = 'ar' }: Title, isAgain = false) => {
    const key = toKey(id, language);
    if (!isKnown({ id, type }) || words.has(key)) return;

    const before = asked.get(key);
    const isOver = before !== undefined && before.until < Date.now();
    if (before !== undefined && !isOver && !isAgain) return;

    missed.delete(key);
    asked.set(key, { times: isAgain && before !== undefined ? before.times + 1 : 1, until: Date.now() + REST });
    waiting.push({ id, type, language });
    timer ??= setTimeout(askForAll, PAUSE);
};
