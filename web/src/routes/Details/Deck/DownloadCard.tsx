// Copyright (C) 2026 The Noir Authors

import React, { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { canDownload, findDownload, useDownloadFilm, useDownloads, useIsAsked, type DownloadedFilm } from 'stremio/common/Downloads';
import { formatSizes, inOnePiece } from 'stremio/common/format';
import describe from 'stremio/routes/Downloads/describe';
import { getProgressWords } from 'stremio/routes/Downloads/useWords';
import pickBest, { type Wish } from '../Streams/pickBest';
import useStreamsByAddon from '../Streams/useStreamsByAddon';
import type { Scales } from '../Streams/weigh';
import styles from './DownloadCard.less';

type Props = {
    streams: MetaDetails['streams'],
    // The source behind the play key. Null when the key goes on with the saved link of the last time, or has nothing.
    playing: Stream | null,
    // How the person ranks the sources. Null leaves them as the add-ons gave them.
    ranking: Wish | null,
    // What each source is worth for the episode.
    scales: Scales,
    film: DownloadedFilm | null,
    // The title is still on its way, or the play key still looks for its source.
    waiting: boolean,
};

type LookProps = { icon: string, name: string, more: string | null };

const Look = ({ icon, name, more }: LookProps) => (
    <React.Fragment>
        <Icon className={styles['icon']} name={icon} />
        <span className={styles['words']}>
            <span className={styles['name']}>{name}</span>
            {more !== null ? <span className={styles['more']}>{more}</span> : null}
        </span>
    </React.Fragment>
);

// Keeps the film or the episode on this computer, and then says how far it is.
const DownloadCard = ({ streams, playing, ranking, scales, film, waiting }: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const downloads = useDownloads();
    const { groups, loadingCount } = useStreamsByAddon(streams);

    // What plays is what is kept. A saved link cannot be asked for again, so then it is the best that the add-ons have.
    const source = useMemo(() => {
        if (playing !== null) return playing;
        const possible = groups.flatMap(({ streams }) => streams).filter(canDownload);
        return pickBest(possible, ranking, scales)[0] ?? null;
    }, [groups, playing, ranking, scales]);
    const addon = groups.find(({ streams }) => source !== null && streams.includes(source))?.addon.transportUrl;
    const download = useDownloadFilm({ stream: source, film, addon });

    // The add-ons are asked for its subtitles first, so it takes some seconds to be in the list.
    const isAsked = useIsAsked(film);

    if (downloads === null) return null;

    const kept = film !== null ? findDownload(downloads.films, film) : null;
    if (kept !== null) {
        const shown = describe(kept, downloads.base, null);
        const { state, percent, done, total } = shown;
        const isReady = state === 'ready';
        const words = getProgressWords(shown, t);
        const saysPercent = state === 'running' || state === 'paused';
        const name = isReady ? t('DETAILS_ON_DEVICE') : saysPercent ? inOnePiece(`${percent}%`) : words ?? '';
        const more = isReady ? t('DETAILS_PLAYS_OFFLINE') : saysPercent ? words ?? (total > 0 ? formatSizes(done, total, t) : null) : percent > 0 ? inOnePiece(`${percent}%`) : null;
        // Not a link: the key that was pressed stays the same one, and so whoever pressed it stays on it.
        return (
            <Button className={classNames(styles['card'], styles[state])} title={t('DOWNLOADS')} onClick={() => navigate('/downloads')}>
                <Look icon={isReady ? 'checkmark' : 'download'} name={name} more={more} />
                {isReady ? null : <span className={styles['line']} style={{ '--done': percent / 100 } as React.CSSProperties} />}
            </Button>
        );
    }

    // Its place is there while the sources come, so nothing beside it moves. Until the play key has its source, nobody knows
    // which one this keeps.
    const isWaiting = playing === null && (waiting || download === null && loadingCount > 0);
    if (download === null && !isWaiting) return null;

    const isOff = isWaiting || isAsked;
    return (
        <Button className={classNames(styles['card'], { 'disabled': isWaiting })} aria-disabled={isOff} onClick={isOff || download === null ? undefined : download}>
            <Look icon={'download'} name={t(isAsked ? 'DETAILS_DOWNLOAD_STARTS' : 'DETAILS_DOWNLOAD')} more={t('DETAILS_WATCH_OFFLINE')} />
        </Button>
    );
};

export default DownloadCard;
