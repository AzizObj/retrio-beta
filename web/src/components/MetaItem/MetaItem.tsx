// Copyright (C) 2026 The Noir Authors

import React, { memo, useCallback, useRef, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { useNavigateWithOrigin } from 'stremio-router';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import useCutText from 'stremio/common/useCutText';
import useHover from 'stremio/common/useHover';
import ActionMenu from 'stremio/components/ActionMenu';
import Button from 'stremio/components/Button';
import Case from 'stremio/components/Case';
import PeekCard, { usePeek } from 'stremio/components/PeekCard';
import Reel from './Reel';
import useNamesInSight from './useNamesInSight';
import styles from './MetaItem.less';

type Props = {
    className?: string,
    name?: string | null,
    // A short line under the name.
    caption?: string | null,
    // The picture, or the picture with something of its own over it.
    poster?: string | null | { src?: string | null, shape?: PosterShape, overlay?: React.ReactNode },
    // The posters of a title, the best one first, and null while nobody knows yet which they are.
    posters?: (string | null | undefined)[] | null,
    posterShape?: PosterShape,
    // How much of it was watched, in percent.
    progress?: number,
    newVideos?: number,
    watched?: boolean,
    href?: string | null,
    deepLinks?: Partial<MetaItemDeepLinks>,
    // Goes on with the title at once, from the reel in the middle of the poster. Without it there is no reel.
    playHref?: string | null,
    // Gets true when the mouse comes to what plays the title, and false when it leaves.
    onPlayPoint?: (pointed: boolean) => void,
    // What the right button of the mouse offers.
    options?: { label: string, value: string }[],
    onOption?: (value: string) => void,
    // The title for the bigger card that comes over a poster under a resting mouse.
    peek?: MetaItemPreviewCatalogsWithExtra,
    // The one that the page is about.
    chosen?: boolean,
    // Its name stands under it whatever the setting is.
    named?: boolean,
    itemKey?: string,
    onPoint?: (key: string, focused: boolean) => void,
    onPointLeave?: () => void,
    // For a page that does something else than open the title: its place there, and what a press does.
    'data-index'?: number,
    onClick?: (event: React.MouseEvent) => void,
};

const NO_OPTIONS: Props['options'] = [];

// A title in a row or on a wall is a cassette in its case. The case is the poster. Who points at it pulls the cassette out a
// little, and its label says the rest. A press opens the title, and the reel in the middle goes on with one that was started.
// The right button of the mouse has everything else.
const MetaItem = memo(({ className, name, caption, poster, posters, posterShape, progress = 0, newVideos = 0, watched, href: ownHref, deepLinks, playHref, onPlayPoint, options = NO_OPTIONS, onOption, peek, chosen = false, named = false, itemKey, onPoint, onPointLeave, 'data-index': index, onClick }: Props) => {
    const { t } = useTranslation();
    const { navigateWithOrigin } = useNavigateWithOrigin();
    const { hoverProps, isHovered } = useHover();
    const [isMenuOpen, setMenuOpen] = useState(false);
    const caseRef = useRef<HTMLElement>(null);
    const menuRef = useRef<HTMLSpanElement>(null);
    const { open: isPeekOpen, close: closePeek, onPosterPoint, onCardEnter, onLeave: onPeekLeave } = usePeek(peek);

    // A long name gets smaller letters, and is measured only once somebody can see it.
    const areNamesInSight = useNamesInSight();
    const [wasLit, setWasLit] = useState(chosen);
    if (!wasLit && (chosen || isHovered)) setWasLit(true);
    const nameRef = useCutText<HTMLSpanElement>(wasLit || named || areNamesInSight ? name : null);

    const picture = poster !== null && typeof poster === 'object' ? poster : { src: poster, shape: posterShape, overlay: null };
    const href = ownHref ?? getMetaDetailsHref(deepLinks);

    const news = newVideos > 0 ? t('CARD_NEW', { number: newVideos }) : null;
    const seen = newVideos === 0 && watched ? t('LIBRARY_WATCHED') : null;

    // The card that opens over the poster waits for these to stay the same.
    const onPlayEnter = useCallback(() => onPlayPoint?.(true), [onPlayPoint]);
    const onPlayLeave = useCallback(() => onPlayPoint?.(false), [onPlayPoint]);

    const follow = (to: string | null, onPress?: Props['onClick']) => ({
        href: to ?? undefined,
        onClick: (event: React.MouseEvent) => {
            closePeek();
            onPress?.(event);
            if (event.defaultPrevented || to === null || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            navigateWithOrigin(to);
        },
    });

    const onCasePoint = (event: React.PointerEvent) => {
        onPosterPoint(event);
        if (itemKey !== undefined && event.pointerType !== 'touch') onPoint?.(itemKey, false);
    };
    const onCaseLeave = () => {
        onPeekLeave();
        onPointLeave?.();
    };
    const onFocus = (event: React.FocusEvent) => {
        setWasLit(true);
        if (itemKey !== undefined && event.currentTarget.matches(':focus-visible')) onPoint?.(itemKey, true);
    };

    // The menu opens where the mouse is. The keyboard has no place of its own, so there it opens at the foot of the case.
    const onContextMenu = (event: React.MouseEvent) => {
        const place = menuRef.current;
        // The menu itself is drawn elsewhere on the page, and React still tells of what happens in it.
        if (options.length === 0 || !place || event.ctrlKey || event.shiftKey || !event.currentTarget.contains(event.target as Node)) return;
        const box = event.currentTarget.getBoundingClientRect();
        event.preventDefault();
        closePeek();
        const isMouse = event.clientX > 0 && event.clientY > 0;
        place.style.left = `${isMouse ? (event.clientX - box.left) / box.width * 100 : 50}%`;
        place.style.top = `${isMouse ? (event.clientY - box.top) / box.height * 100 : 70}%`;
        place.querySelector('button')?.click();
    };

    // When the menu closes the focus comes back here, and goes on to the case.
    const onMenuFocus = (event: React.FocusEvent) => {
        if (event.currentTarget.contains(event.target)) caseRef.current?.focus({ preventScroll: true });
    };

    // Right under the case, so the bars of a row stand in one line whatever the names are.
    const hasBar = progress > 0 || Boolean(playHref);
    const label = (
        <>
            {hasBar ? <span className={styles['bar']}><span className={styles['played']} style={{ transform: `scaleX(${Math.min(progress, 100) / 100})` }} /></span> : null}
            <span ref={nameRef} className={styles['name']} dir={'auto'}>{name}</span>
            {
                caption ?
                    <span className={styles['caption']}>{caption}</span>
                    :
                    null
            }
        </>
    );

    return (
        <div
            {...hoverProps}
            className={classNames(className, styles['card'], picture.shape && styles[picture.shape], { [styles['chosen']]: chosen, [styles['named']]: named, [styles['pointed']]: isHovered || isMenuOpen })}
            onContextMenu={onContextMenu}
        >
            {news !== null ? <span className={classNames(styles['tab'], styles['new'])} aria-hidden={true}>{news}</span> : null}
            {seen !== null ? <span className={classNames(styles['tab'], styles['watched'])} title={seen} aria-hidden={true}><Icon className={styles['check']} name={'checkmark'} /></span> : null}
            <div className={styles['front']} onPointerEnter={onCasePoint} onPointerMove={onCasePoint} onPointerLeave={onCaseLeave}>
                <Button
                    ref={caseRef}
                    className={styles['case']}
                    {...follow(href, onClick)}
                    data-index={index}
                    aria-label={[name, caption, news, seen].filter(Boolean).join(' · ')}
                    aria-haspopup={options.length > 0 ? 'menu' : undefined}
                    onFocus={onFocus}
                >
                    <Case sources={posters !== undefined ? posters : [picture.src]} name={name} />
                    {picture.overlay}
                </Button>
            </div>
            {
                playHref ?
                    <div className={styles['middle']}>
                        <Button
                            className={styles['go-on']}
                            {...follow(playHref)}
                            title={t('LIBRARY_CONTINUE')}
                            aria-label={[t('LIBRARY_RESUME'), name, caption].filter(Boolean).join(' · ')}
                            data-gamepad-skip={''}
                            onFocus={onFocus}
                            onMouseEnter={onPlayEnter}
                            onMouseLeave={onPlayLeave}
                        >
                            <Reel progress={progress} />
                        </Button>
                    </div>
                    :
                    null
            }
            {
                name ?
                    <div className={styles['drawer']}>
                        <div className={styles['label']} aria-hidden={true}>{label}</div>
                    </div>
                    :
                    null
            }
            {
                options.length > 0 ?
                    <span ref={menuRef} className={styles['menu-place']} onFocus={onMenuFocus}>
                        <ActionMenu title={t('CARD_OPTIONS', { name: name ?? '' })} tabIndex={-1} gamepadSkip={true} options={options} onOpen={() => setMenuOpen(true)} onClose={() => setMenuOpen(false)} onSelect={({ value }) => onOption?.(value)}>{null}</ActionMenu>
                    </span>
                    :
                    null
            }
            {
                isPeekOpen && peek ?
                    <PeekCard item={peek} anchor={caseRef} onEnter={onCardEnter} onLeave={onPeekLeave} onClose={closePeek} onPlayEnter={onPlayEnter} onPlayLeave={onPlayLeave} />
                    :
                    null
            }
        </div>
    );
});

MetaItem.displayName = 'MetaItem';

export default MetaItem;
