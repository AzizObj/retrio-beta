// Copyright (C) 2026 The Noir Authors

import { useEffect, useReducer, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { getOwnName, useOwnNames, wantWords } from 'stremio/common/Films';
import useModelState from 'stremio/common/useModelState';
import useToast from 'stremio/common/Toast/useToast';
import { connectDownloads, refreshDownloads, takeAdded, type Download } from './engine';
import renewDownload from './renew';
import useDownloads from './useDownloads';

const SOON = 2 * 1000;
const TRIES = 15;
// Later it is a slow computer, or an engine that starts again.
const LATER = 10 * 1000;
// The page of the downloads looks more often.
const EVERY = 5 * 1000;
// A server that gives nothing for so long, while the internet is there, may be gone for good.
const PATIENCE = 3 * 60 * 1000;

const map = ({ baseUrl }: StreamingServer) => ({ baseUrl });

// Keeps an eye on the films that come down, whatever page is open.
const DownloadsKeeper = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const { baseUrl } = useModelState({ model: 'streaming_server', action: null, map }) as { baseUrl: string | null };
    const films = useDownloads()?.films ?? null;
    const before = useRef<Map<string, Download['state']>>(new Map());
    const [looks, lookAgain] = useReducer((count: number) => count + 1, 0);
    const isComing = films?.some(({ state }) => state === 'waiting' || state === 'running') ?? false;

    useEffect(() => connectDownloads(baseUrl), [baseUrl]);

    // Until the engine answers, and again when it is gone.
    const isMissing = films === null;
    useEffect(() => {
        if (!isMissing) return;
        let timeout: ReturnType<typeof setTimeout>;
        let isCurrent = true;
        const ask = (tries: number) => refreshDownloads().then((isAnswered) => {
            if (!isAnswered && isCurrent) timeout = setTimeout(ask, tries > 1 ? SOON : LATER, tries - 1);
        });
        ask(TRIES);
        return () => {
            isCurrent = false;
            clearTimeout(timeout);
        };
    }, [baseUrl, isMissing]);

    // What failed without the internet asks for its new link when that is back.
    useEffect(() => {
        const onOnline = () => refreshDownloads().then(lookAgain);
        window.addEventListener('online', onOnline);
        return () => window.removeEventListener('online', onOnline);
    }, []);

    useEffect(() => {
        if (!isComing) return;
        const interval = setInterval(refreshDownloads, EVERY);
        return () => clearInterval(interval);
    }, [isComing]);

    const isOwn = useOwnNames();
    // The name is there before the film is, even if no page shows it.
    useEffect(() => {
        if (isOwn) films?.filter(({ state }) => state !== 'ready').forEach(({ about }) => wantWords(about.film));
    }, [isOwn, films]);

    const renewed = useRef(new Set<string>());
    const renewing = useRef(new Set<string>());
    // Asked for or seen on their way since the app was opened, so their failure is news. It is told once.
    const awaited = useRef(new Set<string>());
    // Since when nothing comes, and how much was here at the last look. A server that breaks off after every piece still gives.
    const silent = useRef(new Map<string, number>());
    const had = useRef(new Map<string, number>());
    useEffect(() => {
        if (films === null) return;
        films.forEach(({ id, state, reason, stalled, done, about }) => {
            const last = before.current.get(id);
            if (state !== 'running' || !stalled || !navigator.onLine) silent.current.delete(id);
            else if (!silent.current.has(id) || done > (had.current.get(id) ?? done)) silent.current.set(id, performance.now());
            had.current.set(id, done);
            if (takeAdded(id) || state !== 'failed') awaited.current.add(id);
            const name = (isOwn ? getOwnName(about.film.id) : null) ?? about.film.name;
            if (last !== undefined && last !== state && state === 'ready') {
                toast.show({ type: 'success', title: t('DOWNLOADS_DONE', { name }), timeout: 4000 });
            }
            const isSilent = performance.now() - (silent.current.get(id) ?? Infinity) >= PATIENCE;
            // Once by itself, and after that the person decides.
            if ((isSilent || state === 'failed' && reason === 'link') && navigator.onLine && !renewed.current.has(id)) {
                renewed.current.add(id);
                renewing.current.add(id);
                renewDownload({ id, reason: 'link' }).catch(() => undefined).then(refreshDownloads).finally(() => {
                    renewing.current.delete(id);
                    lookAgain();
                });
            } else if (state === 'failed' && awaited.current.has(id) && !renewing.current.has(id)) {
                awaited.current.delete(id);
                toast.show({
                    type: 'error',
                    title: t('DOWNLOADS_FAILED', { name }),
                    message: t(reason ? `DOWNLOADS_FAILED_${reason.toUpperCase()}` : 'DOWNLOADS_STOPPED_TEXT'),
                    timeout: 8000,
                });
            }
        });
        before.current = new Map(films.map(({ id, state }) => [id, state]));
        [awaited.current, silent.current, had.current].forEach((ids) => ids.forEach((_, id) => before.current.has(id) || ids.delete(id)));
        // A list in which nothing comes stays the same, so nobody else would look when the patience ends.
        const waiting = films.flatMap(({ id }) => renewed.current.has(id) ? [] : silent.current.get(id) ?? []);
        if (waiting.length === 0) return;
        const timeout = setTimeout(lookAgain, Math.max(0, Math.min(...waiting) + PATIENCE - performance.now()));
        return () => clearTimeout(timeout);
    }, [films, looks, isOwn, toast, t]);

    return null;
};

export default DownloadsKeeper;
