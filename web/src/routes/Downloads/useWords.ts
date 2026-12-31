// Copyright (C) 2026 The Noir Authors

import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useName } from 'stremio/common/Films';
import { formatEpisode, formatTimeLeft } from 'stremio/common/format';
import type { Shown } from './describe';

// Null while it comes down and nobody knows yet for how long.
export const getProgressWords = ({ state, stalled, minutesLeft }: Pick<Shown, 'state' | 'stalled' | 'minutesLeft'>, t: TFunction): string | null => {
    if (state === 'paused') return t('DOWNLOADS_PAUSED');
    if (state === 'failed') return t('DOWNLOADS_STOPPED');
    if (state === 'waiting') return t('DOWNLOADS_WAITING');
    if (stalled) return t('DOWNLOADS_STALLED');
    return minutesLeft !== null ? formatTimeLeft(minutesLeft, t) : null;
};

// What the page says about one download.
const useWords = ({ film, ...download }: Shown) => {
    const { t } = useTranslation();
    const name = useName(film);
    return {
        name,
        episode: film.season !== null && film.episode !== null ? formatEpisode({ season: film.season, episode: film.episode }, t) : null,
        progress: getProgressWords(download, t),
    };
};

export default useWords;
