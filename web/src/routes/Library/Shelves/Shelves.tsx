// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { room } from 'stremio/common/People/room';
import useCutText from 'stremio/common/useCutText';
import useMediaQuery from 'stremio/common/useMediaQuery';
import useNextPage from 'stremio/common/useNextPage';
import useRest from 'stremio/common/useRest';
import LibItem from 'stremio/components/LibItem';
import Moment from 'stremio/components/Moment';
import MultiselectMenu from 'stremio/components/MultiselectMenu';
import SegmentedControl from 'stremio/components/SegmentedControl';
import Shelf from './Shelf';
import { getCount, getOpen, getSmall, getTape, toShelves } from './layout';
import styles from './Shelves.less';

const BEFORE_THE_END = 600;
// More types than this do not fit beside the order.
const SHOWN_TYPES = 4;
const VIEW_KEY = 'libraryView';
// In rem, as they are drawn.
const TAPE = 8.25;
const COVER = 17.667;
const COVER_IN_SMALL = 14.286;
// In pixels: a tape narrower than this has no room for a name.
const SMALLEST_TAPE = 124;
const GAP = 0.533;
const OPEN = 47.733;
const OPEN_IN_SMALL = 40;
// Of that width: less leaves no room for the words beside the cover.
const LEAST_OPEN = 0.85;

// In milliseconds: a mouse that crosses a shelf on its way to somewhere else opens nothing.
const OPEN_REST = 260;

type View = 'shelf' | 'covers';

type Select = {
    options: { value: string, label: string }[],
    value?: string,
    onSelect: (value: string) => void,
};

type Props = {
    model: 'library' | 'continue_watching',
    isGuest: boolean,
    library: Library,
    notifications: Notifications,
    typeSelect: Select,
    sortSelect: Select,
    loadNextPage: () => void,
};

const readView = (): View => {
    try {
        return room.getItem(VIEW_KEY) === 'covers' ? 'covers' : 'shelf';
    } catch {
        return 'shelf';
    }
};

const useShelfSizes = (isSmall: boolean) => {
    const ref = useRef<HTMLDivElement>(null);
    const [box, setBox] = useState<{ width: number, rem: number } | null>(null);

    useLayoutEffect(() => {
        const element = ref.current;
        if (element === null) return;
        const measure = () => {
            const width = element.clientWidth;
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
            setBox((box) => box?.width === width && box.rem === rem ? box : { width, rem });
        };
        const observer = new ResizeObserver(measure);
        measure();
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const sizes = useMemo(() => {
        if (box === null || box.width === 0) return null;
        const { width, rem } = box;
        const gap = GAP * rem;
        const count = getCount(width, Math.max(SMALLEST_TAPE, TAPE * rem), gap);
        const wanted = (isSmall ? OPEN_IN_SMALL : OPEN) * rem;
        const tape = getTape(width, count, gap);
        return {
            count,
            width,
            gap,
            tape,
            open: getOpen(width, count, tape, gap, wanted, wanted * LEAST_OPEN),
            small: getSmall(tape, (isSmall ? COVER_IN_SMALL : COVER) * rem, rem),
        };
    }, [box, isSmall]);

    return { ref, sizes };
};

// The library stands on shelves: every title is a tape on its side, and the one that is rested on opens. Once the person has
// left it, it goes back, and the shelf is in line again.
const Shelves = ({ model, isGuest, library, notifications, typeSelect, sortSelect, loadNextPage }: Props) => {
    const { t } = useTranslation();
    const { catalog, selected, selectable } = library;
    const isLibrary = model === 'library';
    const hasNextPage = selectable.nextPage !== null;
    const title = t(isLibrary ? 'LIBRARY_TITLE' : 'BOARD_KEEP_WATCHING');
    const titleRef = useCutText<HTMLHeadingElement>(title);

    const [view, setView] = useState(readView);
    const onView = useCallback((view: string) => {
        setView(view as View);
        try {
            room.setItem(VIEW_KEY, view);
        } catch {
            // The choice holds until the app closes.
        }
    }, []);

    const isSmall = useMediaQuery('(max-width: 1000px)');
    const isLow = useMediaQuery('(max-height: 759px)');
    const { ref: rulerRef, sizes } = useShelfSizes(isSmall || isLow);
    const count = sizes?.count ?? 0;
    const shelves = useMemo(() => count > 0 ? toShelves(catalog, count) : [], [catalog, count]);

    // One is open at a time, and none when the page appears. The next one takes the place of one that was removed.
    const [chosen, setChosen] = useState<{ id: string, focused: boolean } | null>(null);
    const lastIndexRef = useRef(0);
    const foundIndex = chosen !== null ? catalog.findIndex(({ _id }) => _id === chosen.id) : -1;
    const openIndex = chosen === null || foundIndex >= 0 ? foundIndex : Math.min(lastIndexRef.current, catalog.length - 1);
    const openId = catalog[openIndex]?._id ?? null;
    useEffect(() => {
        if (openIndex >= 0) lastIndexRef.current = openIndex;
    }, [openIndex]);

    // The menu of the open tape stands over the others, and the mouse can rest on one of them on its way there.
    const menuOpen = useRef(false);
    const onMenu = useCallback((isOpen: boolean) => {
        menuOpen.current = isOpen;
    }, []);
    const { point, leave } = useRest<string>(useCallback((id) => {
        if (!menuOpen.current) setChosen({ id, focused: false });
    }, []), OPEN_REST);
    const onOpen = useCallback((id: string, focused: boolean) => {
        leave();
        setChosen((chosen) => chosen?.id === id ? chosen : { id, focused });
    }, [leave]);
    const onClose = useCallback(() => setChosen(null), []);

    const pageRef = useRef<HTMLDivElement>(null);
    const type = selected?.request.type;
    const sort = selected?.request.sort;
    useEffect(() => {
        leave();
        setChosen(null);
        pageRef.current?.scrollTo(0, 0);
    }, [type, sort, leave]);

    const onScroll = useNextPage(pageRef, { list: selected, count: catalog.length, hasNextPage, loadNextPage, before: BEFORE_THE_END, layout: `${view}/${count}` });

    const views = useMemo(() => [
        { value: 'shelf', label: t('LIBRARY_VIEW_SHELF'), icon: 'library' },
        { value: 'covers', label: t('LIBRARY_VIEW_COVERS'), icon: 'grid' },
    ], [t]);
    const isEmpty = selected !== null && catalog.length === 0;

    return (
        <div className={classNames(styles['shelves'], 'animation-fade-in', { [styles['small']]: isSmall || isLow })}>
            <header className={styles['head']}>
                <h1 ref={titleRef} className={styles['page-title']}>{title}</h1>
                {
                    typeSelect.options.length > SHOWN_TYPES ?
                        <MultiselectMenu className={styles['select']} {...typeSelect} />
                        :
                        <SegmentedControl options={typeSelect.options} value={typeSelect.value ?? null} ariaLabel={t('LIBRARY_TYPE')} onSelect={typeSelect.onSelect} />
                }
                {sortSelect.options.length > 1 ? <MultiselectMenu className={styles['select']} {...sortSelect} /> : null}
                {isEmpty ? null : <SegmentedControl className={styles['views']} options={views} value={view} ariaLabel={t('LIBRARY_VIEW')} iconsOnly={true} onSelect={onView} />}
            </header>
            <div ref={rulerRef} className={styles['ruler']} />
            {
                isEmpty ?
                    <div className={styles['nothing']}>
                        <Moment
                            art={'shelf'}
                            title={t(isLibrary ? 'LIBRARY_EMPTY_SHELF' : 'LIBRARY_NOTHING_STARTED')}
                            text={t(isLibrary ? 'LIBRARY_EMPTY_SHELF_TEXT' : 'LIBRARY_NOTHING_STARTED_TEXT')}
                            action={{ label: t('LIBRARY_DISCOVER'), icon: 'discover', href: '#/discover' }}
                            other={isLibrary && isGuest ? { label: t('MOVE'), href: '#/move' } : null}
                        />
                    </div>
                    :
                    view === 'covers' ?
                        <div ref={pageRef} className={classNames(styles['page'], styles['covers'])} onScroll={onScroll}>
                            {catalog.map((item) => (
                                <LibItem
                                    {...item}
                                    key={item._id}
                                    notifications={notifications}
                                    removable={isLibrary}
                                    detailsVideosFirst={isLibrary}
                                    started={!isLibrary}
                                />
                            ))}
                        </div>
                        :
                        <div ref={pageRef} className={classNames(styles['page'], styles['rows'])} style={{ '--count': count } as React.CSSProperties} onScroll={onScroll}>
                            {sizes !== null ? shelves.map((items, index) => (
                                <Shelf
                                    key={index}
                                    items={items}
                                    sizes={sizes}
                                    openId={Math.floor(openIndex / count) === index ? openId : null}
                                    openedByFocus={Math.floor(openIndex / count) === index && chosen?.focused === true}
                                    notifications={notifications}
                                    removable={isLibrary}
                                    videosFirst={isLibrary}
                                    onRest={point}
                                    onLeave={leave}
                                    onOpen={onOpen}
                                    onClose={onClose}
                                    onMenu={onMenu}
                                />
                            )) : null}
                        </div>
            }
        </div>
    );
};

export default Shelves;
