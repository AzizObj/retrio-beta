// Copyright (C) 2026 The Noir Authors

export type Result = {
    key: string,
    item: MetaItemPreviewCatalogsWithExtra,
    // The list it came from, when it is the first of a list that is not films or series.
    heading: string | null,
};

export type Answer = {
    name: string,
    content: Loadable<MetaItemPreviewCatalogsWithExtra[]> | null,
};

const MAIN_TYPES = ['movie', 'series'];

const keyOf = ({ type, id }: MetaItemPreviewCatalogsWithExtra) => `${type}/${id}`;

const plain = (text: string) => text.trim().toLocaleLowerCase();

// Exactly the word, then what starts with it, then the rest.
const closeness = (name: string, query: string): number => {
    const written = plain(name);
    return written === query ? 0 : written.startsWith(query) ? 1 : 2;
};

export const isAnswered = ({ content }: Answer) => content !== null && content.type !== 'Loading';

// The answers of all the add-ons in one list, without repeats. What is on screen keeps its place and the late ones go
// under it. Only the exact names stand on top in the order of the add-ons, and only while nobody is moving in the list.
const joinResults = (shown: Result[], answers: Answer[], word: string, moved: boolean): Result[] => {
    const query = plain(word);
    const latest = new Map<string, MetaItemPreviewCatalogsWithExtra>();
    const main: Result[] = [];
    const order = new Map<string, number>();
    const others: Result[] = [];
    const known = new Set(shown.map(({ key }) => key));

    for (const { name, content } of answers) {
        if (content?.type !== 'Ready') continue;
        let heading: string | null = name;
        for (const item of content.content as MetaItemPreviewCatalogsWithExtra[]) {
            const key = keyOf(item);
            if (latest.has(key)) continue;
            latest.set(key, item);
            order.set(key, order.size);
            if (known.has(key)) continue;
            if (MAIN_TYPES.includes(item.type)) {
                main.push({ key, item, heading: null });
            } else {
                others.push({ key, item, heading });
                heading = null;
            }
        }
    }

    main.sort((a, b) => closeness(a.item.name, query) - closeness(b.item.name, query));
    const kept = shown.map((result) => ({ ...result, item: latest.get(result.key) ?? result.item }));
    // The lists of other kinds stand under all the films and series, so they wait for the last answer.
    const last = answers.every(isAnswered) ? others : [];
    if (kept.length === 0) return [...main, ...last];

    if (moved) return [...kept, ...main, ...last];

    const isExact = ({ item }: Result) => closeness(item.name, query) === 0 && MAIN_TYPES.includes(item.type);
    const exact = [...kept, ...main].filter(isExact).sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
    return [...exact, ...[...kept, ...main].filter((result) => !isExact(result)), ...last];
};

export default joinResults;
