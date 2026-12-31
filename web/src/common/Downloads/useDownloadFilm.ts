// Copyright (C) 2026 The Noir Authors

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import useProfile from 'stremio/common/useProfile';
import useToast from 'stremio/common/Toast/useToast';
import askForFilm, { getDownloadLink } from './askForFilm';
import { startAsking } from './asking';
import { getDownloads, type DownloadedFilm } from './engine';
import { findDownload } from './links';
import useDownloads from './useDownloads';

type Props = {
    stream: Stream | null,
    film: DownloadedFilm | null | undefined,
    // The add-on that gave the source.
    addon: string | null | undefined,
};

// Null when the source cannot be kept here.
const useDownloadFilm = ({ stream, film, addon }: Props): (() => void) | null => {
    const { t } = useTranslation();
    const toast = useToast();
    const { addons, settings } = useProfile();
    const isPossible = useDownloads() !== null && !!film && !!addon && stream !== null && getDownloadLink(stream) !== null;

    const download = useCallback(() => {
        if (!film || !addon || stream === null) return;
        const videoId = film.videoId ?? film.id;
        const here = findDownload(getDownloads()?.films ?? [], film);
        const endAsking = here === null || here.state === 'failed' ? startAsking(film) : null;
        if (endAsking === null) {
            toast.show({ type: 'info', title: t('DOWNLOADS_ALREADY'), timeout: 4000 });
            return;
        }
        askForFilm({
            film,
            source: { base: addon, type: film.type, videoId, stream },
            addons,
            subtitleLanguages: [settings.subtitlesLanguage, settings.secondarySubtitlesLanguage],
        })
            .then(() => toast.show({ type: 'success', title: t('DOWNLOAD_ADDED'), timeout: 4000 }))
            // Not the error itself: it could have the link in it.
            .catch(() => toast.show({ type: 'error', title: t('DOWNLOADS_NOT_ADDED'), timeout: 4000 }))
            .finally(endAsking);
    }, [stream, film, addon, addons, settings.subtitlesLanguage, settings.secondarySubtitlesLanguage, toast, t]);

    return isPossible ? download : null;
};

export default useDownloadFilm;
