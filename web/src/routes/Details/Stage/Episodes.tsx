// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import ActionMenu from 'stremio/components/ActionMenu';
import Button from 'stremio/components/Button';
import Image from 'stremio/components/Image';
import { formatDate, formatTimeLeft, getEpisodeName, getOwnEpisodeName, hidesSpoiler, parseDate } from 'stremio/common/format';
import useSeasons from 'stremio/common/useSeasons';
import { NO_PLACE, getMinutesLeft, type Places } from 'stremio/common/WatchProgress';
import useEpisodeNavigation from '../useEpisodeNavigation';
import useSidewaysWheel from './useSidewaysWheel';
import styles from './Episodes.less';

type Props = {
    metaItem: MetaItemMetaDetails,
    // The one that the page is about.
    video: Video,
    places: Places,
    hideSpoilers: boolean,
};

// Some seasons have a thousand episodes, and only the ones around the current one are close.
const NEIGHBORS = 12;
const MOST_BEFORE = 3;

const renderFallback = () => <Icon className={styles['empty']} name={'play'} />;

const Episodes = ({ metaItem, video, places, hideSpoilers }: Props) => {
    const { t, i18n } = useTranslation();
    const { switchEpisode, openVideos } = useEpisodeNavigation();
    // Another season can be looked at without leaving the episode.
    const [season, setSeason] = useState<number | null>(video.season ?? null);
    const { videos, options, selectedSeason } = useSeasons(metaItem.videos, season, null);
    const rowRef = useRef<HTMLDivElement>(null);
    const currentRef = useRef<HTMLDivElement>(null);
    useSidewaysWheel(rowRef);

    const episodes = useMemo(() => {
        const index = Math.max(videos.findIndex(({ id }) => id === video.id), 0);
        return videos.slice(Math.max(index - NEIGHBORS, 0), index + NEIGHBORS + 1);
    }, [videos, video.id]);

    useLayoutEffect(() => {
        setSeason(video.season ?? null);
    }, [video.id, video.season]);

    useLayoutEffect(() => {
        const row = rowRef.current;
        const current = currentRef.current;
        const first = row?.firstElementChild;
        if (!row || !(first instanceof HTMLElement)) return;
        // The ones before it stay in sight, so a person sees where the season stands, and the row starts with a whole one.
        const position = current !== null ? Array.from(row.children).indexOf(current) : 0;
        const step = first.offsetWidth + parseFloat(getComputedStyle(row).columnGap);
        const before = Math.min(MOST_BEFORE, Math.max(Math.floor(row.clientWidth / step) - 2, 0));
        row.scrollTo({ left: Math.max(position - before, 0) * step * (getComputedStyle(row).direction === 'rtl' ? -1 : 1) });
    }, [video.id, selectedSeason]);

    const onSeasonSelect = useCallback(({ value }: { value: string }) => setSeason(Number(value)), []);
    const seasonLabel = options.find(({ value }) => value === String(selectedSeason))?.label ?? null;

    // Only what is not the same for every episode: when it comes, or how much of it is left.
    const getNote = (episode: Video, isOut: boolean) => {
        if (!isOut) return formatDate(episode.released, i18n.language);
        const minutesLeft = episode.watched ? null : getMinutesLeft(places[episode.id] ?? NO_PLACE);
        return minutesLeft !== null ? formatTimeLeft(minutesLeft, t) : null;
    };

    return (
        <section className={styles['episodes']} aria-label={t('EPISODES')}>
            <div className={styles['heading']}>
                {
                    options.length > 1 ?
                        <ActionMenu className={styles['season']} title={t('SEASON')} options={options} onSelect={onSeasonSelect}>
                            {seasonLabel}
                            <Icon className={styles['arrow']} name={'chevron-down'} />
                        </ActionMenu>
                        :
                        seasonLabel !== null ? <div className={styles['only-season']}>{seasonLabel}</div> : null
                }
                <Button className={styles['all']} title={t('DETAILS_EPISODES_COUNT', { count: videos.length })} onClick={() => openVideos(video, selectedSeason)}>
                    {t('DETAILS_ALL_EPISODES')}
                    <span className={styles['count']}>{videos.length}</span>
                    <Icon className={styles['forward']} name={'chevron-forward'} />
                </Button>
            </div>
            <div ref={rowRef} className={styles['row']}>
                {
                    episodes.map((episode) => {
                        const isCurrent = episode.id === video.id;
                        const released = parseDate(episode.released);
                        const isOut = released === null || released.getTime() <= Date.now();
                        const title = getEpisodeName(episode, t);
                        const note = getNote(episode, isOut);
                        return (
                            <Button
                                key={episode.id}
                                ref={isCurrent ? currentRef : undefined}
                                className={classNames(styles['episode'], {
                                    [styles['current']]: isCurrent,
                                    [styles['quiet']]: !isCurrent && (episode.watched || !isOut),
                                })}
                                title={title}
                                aria-current={isCurrent}
                                onClick={isCurrent ? undefined : () => switchEpisode(episode.deepLinks.metaDetailsStreams)}
                            >
                                <div className={styles['still']}>
                                    <Image
                                        className={classNames(styles['image'], { [styles['blurred']]: hidesSpoiler(episode, hideSpoilers) })}
                                        src={episode.thumbnail ?? undefined}
                                        alt={''}
                                        renderFallback={renderFallback}
                                    />
                                    {note !== null ? <div className={styles['note']}>{note}</div> : null}
                                    {
                                        episode.watched && !isCurrent ?
                                            <div className={styles['watched']}><Icon className={styles['check']} name={'checkmark'} /></div>
                                            :
                                            null
                                    }
                                </div>
                                <div className={styles['name']}>
                                    {typeof episode.episode === 'number' && getOwnEpisodeName(episode) !== null ? <span className={styles['number']}>{episode.episode}</span> : null}
                                    <span className={styles['words']} dir={'auto'}>{title}</span>
                                </div>
                            </Button>
                        );
                    })
                }
            </div>
        </section>
    );
};

export default Episodes;
