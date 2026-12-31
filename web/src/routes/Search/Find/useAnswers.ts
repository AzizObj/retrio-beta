// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useRef } from 'react';
import { useTranslate } from 'stremio/common';
import joinResults, { isAnswered, type Answer, type Result } from './joinResults';

// How many lists are asked at once.
const STEP = 4;
// A slow add-on does not hold the ones after it for longer than this.
const PATIENCE = 1500;

type Range = { start: number, end: number };
type Kept = { query: string | null, results: Result[] };

// Asks every list for the word, a few at a time, and joins what they answer. The results of the old word stay until the
// first ones of the new word come.
const useAnswers = (query: string | null, catalogs: CatalogWithExtra[], loadRange: (range: Range) => void, moved: boolean) => {
    const translate = useTranslate();
    const kept = useRef<Kept>({ query: null, results: [] });

    useEffect(() => {
        const start = catalogs.findIndex(({ content }) => content === null);
        if (query === null || start === -1) return;
        const ask = () => loadRange({ start, end: Math.min(catalogs.length, start + STEP) - 1 });
        if (!catalogs.some(({ content }) => content?.type === 'Loading')) {
            ask();
            return;
        }

        const timer = setTimeout(ask, PATIENCE);
        return () => clearTimeout(timer);
    }, [query, catalogs, loadRange]);

    const answered = catalogs.every(isAnswered);
    const joined = useMemo(() => {
        if (query === null) return [];
        const answers: Answer[] = catalogs.map((catalog) => ({ name: translate.catalogTitle(catalog), content: catalog.content }));
        return joinResults(kept.current.query === query ? kept.current.results : [], answers, query, moved);
    }, [query, catalogs]);

    if (query === null || joined.length > 0 || answered) kept.current = { query, results: joined };

    return {
        results: kept.current.results,
        // They are the answers to the word before.
        old: kept.current.query !== query,
        nothing: query !== null && answered && joined.length === 0,
        failed: catalogs.length > 0 && catalogs.every(({ content }) => content?.type === 'Err' && (content.content as unknown) !== 'EmptyContent'),
    };
};

export default useAnswers;
