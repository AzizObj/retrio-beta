// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import isEmptyAnswer from '../isEmptyAnswer';
import { askEngine, isFilmsUrl } from './engine';
import useEngine from './useEngine';

// The id that every profile already knows our own films by.
const FILMS_ADDON = 'com.linvo.cinemeta';

type List = { addon?: { manifest: { id: string } }, request?: { base: string }, content?: { type: string, content?: unknown } | null };

export const isOfFilms = ({ addon, request }: List) => addon?.manifest.id === FILMS_ADDON || request !== undefined && isFilmsUrl(request.base);

// Whether a list of our own films did not come. One that is empty did.
export const isWithoutFilms = (list: List) => isOfFilms(list) && list.content?.type === 'Err' && !isEmptyAnswer(list.content.content);

// What to say in the place of films that did not come, when a key is what they need or the clock of
// the computer is wrong. Null when it is something else, or when nothing is missing.
const useFilmsProblem = (isMissing: boolean) => {
    const { t } = useTranslation();
    const engine = useEngine();
    const base = engine?.base ?? null;
    const needsKey = isMissing && engine !== null && (!engine.ready || engine.refused);
    const isRefused = needsKey && engine.ready;

    // TMDB can refuse a key at any time, and only the engine hears of it.
    useEffect(() => {
        if (isMissing && base !== null) askEngine(base);
    }, [isMissing, base]);

    const isClockWrong = isMissing && engine?.clock === true;

    return useMemo(() => isClockWrong ? {
        title: t('FILMS_CLOCK'),
        text: t('FILMS_CLOCK_TEXT'),
        action: { label: t('TRY_AGAIN'), onClick: () => location.reload(), isMain: true },
    } : needsKey ? {
        title: t(isRefused ? 'FILMS_KEY_STOPPED' : 'FILMS_NEED_KEY'),
        text: t(isRefused ? 'FILMS_REFUSED' : 'FILMS_NEED_KEY_TEXT'),
        action: { label: t(isRefused ? 'SETTINGS' : 'FILMS_ADD_KEY'), href: '#/settings/integrations', isMain: true },
    } : null, [t, isClockWrong, needsKey, isRefused]);
};

export default useFilmsProblem;
