// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { useCore } from 'stremio/core';
import Button from 'stremio/components/Button';
import Image from 'stremio/components/Image';
import Logo from 'stremio/components/Logo';
import ToggleButton from 'stremio/components/ToggleButton';
import { Facts } from 'stremio/components/MetaPreview';
import { Tooltip } from 'stremio/common/Tooltips';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { useNameplate, usePosters, useText } from 'stremio/common/Films';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import useMetaLinks from 'stremio/common/useMetaLinks';
import { formatRuntime, formatYears, withoutAddresses } from 'stremio/common/format';
import CONSTANTS from 'stremio/common/CONSTANTS';
import getScrollParent from 'stremio/common/getScrollParent';
import placePeek, { peekWidth, type Box, type Place } from './placePeek';
import useFullItem from './useFullItem';
import { isDecoded } from './preparePeek';
import styles from './PeekCard.less';

type Props = {
    item: MetaItemPreviewCatalogsWithExtra,
    // The poster the card grows from.
    anchor: React.RefObject<HTMLElement>,
    onEnter: () => void,
    onLeave: () => void,
    onClose: () => void,
    onPlayEnter: () => void,
    onPlayLeave: () => void,
};

const renderNothing = () => null;

// The page the card stays in: the part of the window that the scrolled page takes, away from the bars.
const boundsOf = (anchor: HTMLElement): Box => {
    const view = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight };
    const page = getScrollParent(anchor)?.getBoundingClientRect() ?? view;
    const left = Math.max(page.left, view.left);
    const top = Math.max(page.top, view.top);
    return { left, top, width: Math.min(page.right, view.right) - left, height: Math.min(page.bottom, view.bottom) - top };
};

// The height of the card follows its width, so the width is given first.
const measure = (card: HTMLElement, anchor: HTMLElement): Place => {
    const rem = parseFloat(window.getComputedStyle(document.documentElement).fontSize);
    const bounds = boundsOf(anchor);
    const poster = anchor.getBoundingClientRect();
    const width = peekWidth(poster, bounds.width, rem);
    card.style.width = `${width}px`;
    return placePeek(poster, { width, height: card.offsetHeight }, bounds, rem);
};

// A bigger look at a title of a row, over its poster: its picture and logo, its facts and scores, a few lines
// about it, and the buttons of the Spotlight.
const PeekCard = ({ item: rowItem, anchor, onEnter, onLeave, onClose, onPlayEnter, onPlayLeave }: Props) => {
    const { t } = useTranslation();
    const item = useFullItem(rowItem);
    const core = useCore();
    const card = useRef<HTMLDivElement>(null);
    const [place, setPlace] = useState<Place | null>(null);
    const { groups, imdb } = useMetaLinks(item.links);
    const { name, logo } = useNameplate(item);
    const posters = usePosters(item, item.poster);
    const description = withoutAddresses(useText(item));
    const genres = groups.find(({ category }) => category === CONSTANTS.GENRES_LINK_CATEGORY)?.links.map(({ label }) => t(label)).join(t('LIST_SEPARATOR')) ?? null;
    const detailsHref = getMetaDetailsHref(item.deepLinks) ?? undefined;
    const watchHref = item.deepLinks.player ?? item.deepLinks.metaDetailsStreams ?? item.deepLinks.metaDetailsVideos;
    const trailerHref = item.trailerStreams[0]?.deepLinks.player ?? null;
    const libraryLabel = item.inLibrary ? t('REMOVE_FROM_LIB') : t('ADD_TO_LIB');
    // The poster, already loaded for the row, stands in until the wider picture comes. Mostly it is ready before the card opens.
    const [pictureLoaded, setPictureLoaded] = useState(() => isDecoded(item.background));
    const hasPoster = typeof item.poster === 'string' && item.poster.length > 0;
    const hasBackground = typeof item.background === 'string' && item.background.length > 0;

    // Placed again when its height changes, as when the scores arrive.
    useLayoutEffect(() => {
        if (card.current === null || anchor.current === null) return;
        const element = card.current;
        const poster = anchor.current;
        const update = () => setPlace(measure(element, poster));
        update();
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => observer.disconnect();
    }, [anchor]);

    // Another page in front closes it.
    const routeActive = useRouteActive();
    useEffect(() => {
        if (!routeActive) onClose();
    }, [routeActive, onClose]);

    // The mouse can still be on the button when the card goes.
    useEffect(() => onPlayLeave, [onPlayLeave]);

    const onToggleLibrary = () => {
        core.transport.dispatch({
            action: 'Ctx',
            args: item.inLibrary ?
                { action: 'RemoveFromLibrary', args: item.id }
                :
                { action: 'AddToLibrary', args: item },
        });
    };

    // Going to a page closes the card; the library button keeps it.
    const onClick = (event: React.MouseEvent) => {
        if ((event.target as HTMLElement).closest('a') !== null) onClose();
    };

    return createPortal((
        <div
            ref={card}
            className={classNames(styles['peek-card'], { [styles['placed']]: place !== null })}
            style={place !== null ? {
                left: place.left,
                top: place.top,
                width: place.width,
                transformOrigin: `${place.originX}px ${place.originY}px`,
            } : undefined}
            role={'group'}
            aria-label={name}
            onPointerEnter={onEnter}
            onPointerLeave={onLeave}
            onClick={onClick}
        >
            <Button className={styles['art']} href={detailsHref} tabIndex={-1} aria-label={name}>
                {
                    hasPoster ?
                        <Image className={classNames(styles['picture'], styles['stand-in'])} src={posters?.find(Boolean) ?? undefined} alt={''} renderFallback={renderNothing} />
                        :
                        null
                }
                {
                    hasBackground ?
                        <Image
                            className={classNames(styles['picture'], { [styles['loaded']]: pictureLoaded })}
                            src={item.background ?? undefined}
                            alt={''}
                            renderFallback={renderNothing}
                            onLoad={() => setPictureLoaded(true)}
                        />
                        :
                        null
                }
                <div className={styles['scrim']} />
                <Logo className={styles['logo']} logo={logo} name={name} small={true} onDark={true} />
            </Button>
            <div className={styles['body']}>
                <Facts
                    className={styles['facts']}
                    items={[formatYears(item.releaseInfo, item.released), formatRuntime(item.runtime, t)]}
                    imdb={imdb}
                    id={item.id}
                    title={item.name}
                    type={item.type}
                />
                {
                    genres !== null && genres.length > 0 ?
                        <div className={styles['genres']}>{genres}</div>
                        :
                        null
                }
                {
                    description !== null ?
                        <p className={styles['description']} dir={'auto'}>{description}</p>
                        :
                        null
                }
                <div className={styles['actions']}>
                    {
                        watchHref !== null ?
                            <Button className={styles['watch']} href={watchHref} onMouseEnter={onPlayEnter} onMouseLeave={onPlayLeave}>
                                <Icon className={styles['icon']} name={'play'} />
                                <div className={styles['label']}>{t('BOARD_SPOTLIGHT_WATCH')}</div>
                            </Button>
                            :
                            null
                    }
                    <ToggleButton
                        className={styles['toggle']}
                        variant={'library'}
                        on={item.inLibrary}
                        label={libraryLabel}
                        onClick={onToggleLibrary}
                    />
                    {
                        trailerHref !== null ?
                            <Button className={styles['round']} href={trailerHref} aria-label={t('TRAILER')}>
                                <Tooltip label={t('TRAILER')} position={'top'} />
                                <Icon className={styles['icon']} name={'trailer'} />
                            </Button>
                            :
                            null
                    }
                </div>
            </div>
        </div>
    ), document.body);
};

export default PeekCard;
