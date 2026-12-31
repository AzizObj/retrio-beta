// Copyright (C) 2017-2026 Smart code 203358507

import React, { memo, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { getInterfaceRect } from 'stremio/common/interfaceScale';
import getScrollParent from 'stremio/common/getScrollParent';
import useRowMenu from 'stremio/common/useRowMenu';
import { formatTimeLeft, getEpisodeName, getOwnEpisodeName, hidesSpoiler } from 'stremio/common/format';
import { NO_PLACE, getMinutesLeft, getPercent, type Place } from 'stremio/common/WatchProgress';
import Button from 'stremio/components/Button';
import Image from 'stremio/components/Image';
import Popup from 'stremio/components/Popup';
import ProgressBar from 'stremio/components/ProgressBar';
import WatchedBadge from 'stremio/components/WatchedBadge';
import styles from './Video.less';

type Props = {
    video: Video,
    releasedLabel: string | null,
    hideSpoilers: boolean,
    openEpisode: (href: string) => void,
    selected: boolean,
    seasonWatched: boolean,
    place?: Place,
    // A word before the date, such as that this one is playing.
    note?: string | null,
    onSelect?: () => void,
    onMarkVideoWatched: (video: Pick<Video, 'id' | 'released'>, watched: boolean) => void,
    onMarkSeasonWatched: (season: number, watched: boolean) => void,
};

type LabelProps = React.ComponentProps<typeof Button> & {
    ref: React.Ref<HTMLDivElement>,
};

const renderThumbnailFallback = () => (
    <div className={styles['thumbnail-empty']}>
        <Icon className={styles['thumbnail-empty-icon']} name={'tv'} />
    </div>
);

const Video = ({ video, releasedLabel, hideSpoilers, openEpisode, selected, seasonWatched, place = NO_PLACE, note = null, onSelect, onMarkVideoWatched, onMarkSeasonWatched }: Props) => {
    const { t } = useTranslation();
    const { open, closeMenu, labelProps, menuProps } = useRowMenu();
    const rowRef = useRef<HTMLDivElement>(null);
    // A list that opens is there at once. It only moves for an episode that comes later.
    const arrived = useRef(false);

    const { id, thumbnail, season, episode, released, upcoming, watched, scheduled, deepLinks } = video;
    const ownName = getOwnEpisodeName(video);
    const name = getEpisodeName(video, t);
    const progress = getPercent(place);
    const minutesLeft = getMinutesLeft(place);
    // Only its page knows whether the source of the saved link is this episode.
    const savedHref = place.link !== null && deepLinks.metaDetailsStreams ? `${deepLinks.metaDetailsStreams}?play=1` : place.link;
    const playerHref = deepLinks.player ?? savedHref;
    const hasProgress = progress > 0;
    const blurThumbnail = hidesSpoiler(video, hideSpoilers);
    const shouldScroll = selected && (!watched || hasProgress);

    useEffect(() => {
        const row = rowRef.current;
        const behavior = arrived.current ? 'smooth' : 'instant';
        arrived.current = true;
        const scrollParent = shouldScroll ? getScrollParent(row) : null;
        if (!row || !scrollParent) {
            return;
        }

        const rowBounds = getInterfaceRect(row);
        const listBounds = getInterfaceRect(scrollParent);
        const offset = rowBounds.top + rowBounds.height / 2 - listBounds.top - listBounds.height / 2;
        scrollParent.scrollTo({ top: scrollParent.scrollTop + offset, behavior });
    }, [shouldScroll]);

    const handleClick = useCallback(() => {
        onSelect?.();
        openEpisode(deepLinks.metaDetailsStreams);
    }, [onSelect, openEpisode, deepLinks.metaDetailsStreams]);

    const handleWatchClick = useCallback((event: React.MouseEvent) => {
        closeMenu();
        if (playerHref !== null) {
            event.stopPropagation();
            onSelect?.();
        }
    }, [closeMenu, onSelect, playerHref]);

    const handleToggleWatched = useCallback((event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        onMarkVideoWatched({ id, released }, !watched);
    }, [closeMenu, onMarkVideoWatched, id, released, watched]);

    const handleToggleSeasonWatched = useCallback((event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        onMarkSeasonWatched(season!, !seasonWatched);
    }, [closeMenu, onMarkSeasonWatched, season, seasonWatched]);

    const renderLabel = useCallback(({ className, children, ref, ...props }: LabelProps) => (
        <Button
            {...props}
            ref={ref}
            className={classNames(className, styles['video'], { [styles['selected']]: selected, [styles['watched']]: watched })}
            title={name}
        >
            <div className={styles['thumbnail']}>
                <Image
                    className={classNames(styles['image'], { [styles['blurred']]: blurThumbnail })}
                    src={thumbnail ?? undefined}
                    alt={''}
                    renderFallback={renderThumbnailFallback}
                />
                {
                    watched ?
                        <WatchedBadge className={styles['watched-badge']} />
                        :
                        null
                }
                {
                    hasProgress ?
                        <ProgressBar className={styles['progress']} value={progress} />
                        :
                        null
                }
            </div>
            <div className={styles['info']}>
                <div className={styles['title']}>
                    {typeof episode === 'number' && ownName !== null ? `${episode}. ` : null}
                    <bdi>{name}</bdi>
                </div>
                <div className={styles['meta']}>
                    {note !== null ? <span className={styles['note']}>{note}</span> : null}
                    {
                        releasedLabel !== null ?
                            <span>{releasedLabel}</span>
                            :
                            scheduled ?
                                <span>{t('TBA')}</span>
                                :
                                null
                    }
                    {
                        minutesLeft !== null ?
                            <span className={styles['time-left']}>{formatTimeLeft(minutesLeft, t)}</span>
                            :
                            null
                    }
                    {
                        upcoming && !watched ?
                            <span className={styles['upcoming']}>{t('UPCOMING')}</span>
                            :
                            null
                    }
                </div>
            </div>
            {children}
        </Button>
    ), [selected, watched, ownName, name, thumbnail, blurThumbnail, hasProgress, progress, episode, releasedLabel, scheduled, minutesLeft, upcoming, note, t]);

    const renderMenu = useCallback(() => (
        <div className={styles['menu']} {...menuProps}>
            <Button className={styles['option']} href={playerHref ?? undefined} title={t('CTX_WATCH')} onClick={handleWatchClick}>
                <div className={styles['option-label']}>{t('CTX_WATCH')}</div>
            </Button>
            <Button className={styles['option']} title={watched ? t('CTX_MARK_NON_WATCHED') : t('CTX_MARK_WATCHED')} onClick={handleToggleWatched}>
                <div className={styles['option-label']}>{watched ? t('CTX_MARK_NON_WATCHED') : t('CTX_MARK_WATCHED')}</div>
            </Button>
            {
                typeof season === 'number' ?
                    <Button className={styles['option']} title={seasonWatched ? t('CTX_UNMARK_REST') : t('CTX_MARK_REST')} onClick={handleToggleSeasonWatched}>
                        <div className={styles['option-label']}>{seasonWatched ? t('CTX_UNMARK_REST') : t('CTX_MARK_REST')}</div>
                    </Button>
                    :
                    null
            }
        </div>
    ), [menuProps, playerHref, handleWatchClick, handleToggleWatched, handleToggleSeasonWatched, watched, season, seasonWatched, t]);

    return (
        <div ref={rowRef} className={styles['row']}>
            <Popup
                {...labelProps}
                open={open}
                menuClassName={styles['menu-container']}
                renderLabel={renderLabel}
                renderMenu={renderMenu}
                onClick={handleClick}
                onCloseRequest={closeMenu}
            />
        </div>
    );
};

export default memo(Video);
