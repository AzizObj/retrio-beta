// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { useNavigateWithOrigin } from 'stremio-router';
import { formatRuntime, formatTimeLeft, formatYears, parseRuntime } from 'stremio/common/format';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import { useName, usePosters } from 'stremio/common/Films';
import useCutText from 'stremio/common/useCutText';
import useMetaLinks from 'stremio/common/useMetaLinks';
import usePreparedFilm from 'stremio/common/usePreparedFilm';
import ActionMenu from 'stremio/components/ActionMenu';
import Button from 'stremio/components/Button';
import Case from 'stremio/components/Case';
import toPreview, { type LibCard } from 'stremio/components/LibItem/toPreview';
import useLibItemMenu from 'stremio/components/LibItem/useLibItemMenu';
import useWatchCard from 'stremio/components/LibItem/useWatchCard';
import { Scores } from 'stremio/components/MetaPreview';
import { useTitle } from 'stremio/components/TitleWindow';
import useAway from './useAway';
import styles from './Shelves.less';

const GENRES = 'Genres';
const SHOWN_GENRES = 2;
// As long as the tapes slide, in milliseconds.
const LEAVING = 420;

type Props = {
    item: LibCard,
    episodes?: NotificationItem[],
    left: number,
    // Where its tape stood before it opened, and where it stands now.
    from: number,
    home: number,
    // How large the poster of the tape is beside the cover.
    small: number,
    width: number,
    isLeaving: boolean,
    // The focus opened the tape, so it goes on to the cover.
    takesFocus: boolean,
    removable: boolean,
    videosFirst: boolean,
    onLeft: (id: string) => void,
    onClose: () => void,
    onMenu: (isOpen: boolean) => void,
};

// The cover of the chosen title, what it is, and the key that goes on with it.
const OpenTape = ({ item, episodes, left, from, home, small, width, isLeaving, takesFocus, removable, videosFirst, onLeft, onClose, onMenu }: Props) => {
    const { t } = useTranslation();
    const { navigateWithOrigin } = useNavigateWithOrigin();
    const ref = useRef<HTMLDivElement>(null);
    const coverRef = useRef<HTMLElement>(null);
    const [pointed, setPointed] = useState(false);
    const name = useName({ id: item._id, type: item.type, name: item.name });
    const posters = usePosters({ id: item._id, type: item.type }, item.poster);
    const nameRef = useCutText<HTMLHeadingElement>(name);

    const full = useTitle(useMemo(() => toPreview(item), [item]));
    const { groups, imdb } = useMetaLinks(full.links);
    const { caption, percent, place, playerHref, newEpisodeHref } = useWatchCard(item, item._id, episodes);
    usePreparedFilm(pointed ? place : null);

    const { metaDetailsStreams } = item.deepLinks;
    const isStarted = percent > 0 || newEpisodeHref !== null || (item.type === 'series' && Boolean(caption));
    const detailsHref = (videosFirst ? null : newEpisodeHref) ?? getMetaDetailsHref(item.deepLinks, videosFirst);
    const playPage = newEpisodeHref ?? metaDetailsStreams;
    const playHref = playPage ? `${playPage}?play=1` : playerHref;
    // A series that nobody started has no episode to play yet.
    const showsEpisodes = item.type === 'series' && !isStarted;
    const mainHref = showsEpisodes ? getMetaDetailsHref(item.deepLinks, true) : playHref ?? detailsHref;
    const mainLabel = showsEpisodes ? 'BOARD_EPISODES' : isStarted ? 'LIBRARY_CONTINUE' : 'LIBRARY_PLAY';

    const menu = useLibItemMenu({ id: item._id, watched: item.watched, removable, started: item.progress > 0 || !removable, playHref: showsEpisodes ? null : playHref, detailsHref });

    // Before the focus: one that comes back while it closes takes it again.
    useLayoutEffect(() => {
        if (ref.current !== null) ref.current.inert = isLeaving;
    }, [isLeaving]);

    useLayoutEffect(() => {
        if (takesFocus) coverRef.current?.focus({ preventScroll: true });
    }, [takesFocus]);

    const away = useAway(ref, !isLeaving, !takesFocus, onClose);

    const onMenuOpen = () => {
        away.hold();
        onMenu(true);
    };
    const onMenuClose = () => {
        onMenu(false);
        away.release();
    };
    useEffect(() => () => onMenu(false), [onMenu]);

    useEffect(() => {
        if (!isLeaving) return;
        const timer = setTimeout(() => onLeft(item._id), LEAVING);
        return () => clearTimeout(timer);
    }, [isLeaving, item._id, onLeft]);

    const follow = (href: string | null) => ({
        href: href ?? undefined,
        onClick: (event: React.MouseEvent) => {
            if (href === null || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            navigateWithOrigin(href);
        },
    });

    // Another device can have the place in the film, and then only the length of the film tells how much is left.
    const minutes = parseRuntime(full.runtime) / 60000;
    const about = caption || (percent > 0 && item.type === 'movie' && minutes > 0 ? formatTimeLeft(Math.max(1, Math.round(minutes * (1 - percent / 100))), t) : null);
    const years = formatYears(full.releaseInfo, full.released);
    const length = formatRuntime(full.runtime, t);
    const genres = (groups.find(({ category }) => category === GENRES)?.links ?? [])
        .slice(0, SHOWN_GENRES)
        .map(({ label }) => t(label))
        .join(t('LIST_COMMA'));

    const stand = { 'insetInlineStart': left, 'inlineSize': width, '--from': `${from - left}px`, '--home': `${home - left}px`, '--small': small } as React.CSSProperties;

    return (
        <div ref={ref} className={classNames(styles['open'], { [styles['leaving']]: isLeaving })} style={stand} {...away.handlers}>
            <Button ref={coverRef} className={styles['cover']} aria-label={name} {...follow(detailsHref)}>
                <Case sources={posters} name={name} />
            </Button>
            <div className={styles['details']}>
                <h2 ref={nameRef} className={styles['title']} dir={'auto'} title={name}>{name}</h2>
                <div className={styles['facts']}>
                    {years !== null ? <span className={styles['figure']}>{years}</span> : null}
                    {length ? <span>{length}</span> : null}
                    {genres.length > 0 ? <span className={styles['genres']}>{genres}</span> : null}
                </div>
                <Scores className={styles['scores']} imdb={imdb} id={item._id} title={item.name} type={item.type} />
                {percent > 0 ? <div className={styles['progress']}><div className={styles['played']} style={{ transform: `scaleX(${percent / 100})` }} /></div> : null}
                {
                    about !== null ?
                        <p className={styles['caption']}>{about}</p>
                        :
                        item.watched ? <p className={styles['caption']}><Icon className={styles['check']} name={'checkmark'} />{t('LIBRARY_WATCHED')}</p> : null
                }
                <div className={styles['keys']}>
                    {
                        mainHref !== null ?
                            <Button className={styles['main']} onMouseEnter={() => setPointed(true)} onMouseLeave={() => setPointed(false)} {...follow(mainHref)}>
                                {showsEpisodes ? null : <Icon className={styles['icon']} name={'play'} />}
                                {t(mainLabel)}
                            </Button>
                            :
                            null
                    }
                    <ActionMenu className={styles['more']} title={t('MORE')} options={menu.options} onOpen={onMenuOpen} onClose={onMenuClose} onSelect={({ value }) => menu.onSelect(value)}>
                        <Icon className={styles['icon']} name={'more-horizontal'} />
                    </ActionMenu>
                </div>
            </div>
        </div>
    );
};

export default OpenTape;
