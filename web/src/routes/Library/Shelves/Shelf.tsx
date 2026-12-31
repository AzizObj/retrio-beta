// Copyright (C) 2026 The Noir Authors

import React, { Fragment, memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import type { LibCard } from 'stremio/components/LibItem/toPreview';
import ClosedTape from './ClosedTape';
import OpenTape from './OpenTape';
import { getOpening, type Opening } from './layout';
import styles from './Shelves.less';

export type Sizes = {
    width: number,
    tape: number,
    gap: number,
    open: number,
    // How large the poster of a closed tape is beside an open cover.
    small: number,
};

type Props = {
    items: LibCard[],
    sizes: Sizes,
    openId: string | null,
    openedByFocus: boolean,
    notifications: Notifications,
    removable: boolean,
    videosFirst: boolean,
    onRest: (id: string) => void,
    onLeave: () => void,
    onOpen: (id: string, focused: boolean) => void,
    onClose: () => void,
    onMenu: (isOpen: boolean) => void,
};

type Open = { place: number, opening: Opening } | null;

const getShift = (index: number, open: Open) => open === null || index === open.place ? 0 : index < open.place ? open.opening.before : open.opening.after;

// Whether the shelf is in the view, or one shelf away from it.
const useNear = () => {
    const ref = useRef<HTMLDivElement>(null);
    const [near, setNear] = useState(false);

    useLayoutEffect(() => {
        const element = ref.current;
        if (element === null) return;
        const observer = new IntersectionObserver((entries) => setNear(entries[entries.length - 1].isIntersecting), { root: element.parentElement, rootMargin: '100% 0px' });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    return { ref, near };
};

// One row of tapes. The one that opens makes the others slide, and nothing changes its width. Its cover grows out of the poster
// that stood there, and goes back into it.
const Shelf = memo(({ items, sizes, openId, openedByFocus, notifications, removable, videosFirst, onRest, onLeave, onOpen, onClose, onMenu }: Props) => {
    const { ref, near } = useNear();
    const { width, tape, gap, open, small } = sizes;
    const place = items.findIndex(({ _id }) => _id === openId);
    const opening = place >= 0 ? getOpening(place, width, tape, gap, open) : null;
    const shownId = opening !== null ? openId : null;
    const shown: Open = opening !== null ? { place, opening } : null;
    // How the shelf stood before the one that is open now.
    const beforeRef = useRef<Open>(null);

    // The one that closes stays until it is gone from the eye. In the first frame it is not in the list yet, and only the last
    // one knows of it: without that it would be gone for a frame, and would come back with nothing left to move.
    const [leaving, setLeaving] = useState<{ id: string, left: number }[]>([]);
    const lastRef = useRef<{ id: string, left: number } | null>(null);
    useLayoutEffect(() => {
        const last = lastRef.current;
        if (last !== null && last.id !== shownId) {
            setLeaving((leaving) => [...leaving.filter(({ id }) => id !== last.id), last]);
        }
        if (shownId !== null) setLeaving((leaving) => leaving.filter(({ id }) => id !== shownId));
    }, [shownId]);
    useLayoutEffect(() => {
        lastRef.current = shownId !== null && opening !== null ? { id: shownId, left: opening.left } : null;
        beforeRef.current = shown;
    }, [shownId, opening?.left]);
    const onLeft = useCallback((left: string) => setLeaving((leaving) => leaving.filter(({ id }) => id !== left)), []);

    const getStart = (index: number, open = shown) => index * (tape + gap) + getShift(index, open);
    const isOut = (index: number) => getStart(index) >= width || getStart(index) + tape <= 0;
    // A narrow shelf shows only a part of the tapes at its ends.
    const isCutAt = (edge: number) => items.some((_, index) => getStart(index) < edge - 1 && getStart(index) + tape > edge + 1);
    const last = lastRef.current;
    const getLeft = (id: string) => id === shownId ? opening?.left : last?.id === id ? last.left : leaving.find((one) => one.id === id)?.left;

    return (
        <div ref={ref} className={styles['shelf']}>
            {
                near ?
                    <div className={styles['row']}>
                        {items.map((item, index) => {
                            const left = getLeft(item._id);
                            const episodes = notifications.items?.[item._id];
                            return (
                                <Fragment key={item._id}>
                                    {
                                        left !== undefined ?
                                            <OpenTape
                                                item={item}
                                                episodes={episodes}
                                                left={left}
                                                from={getStart(index, beforeRef.current)}
                                                home={getStart(index)}
                                                small={small}
                                                width={open}
                                                isLeaving={index !== place}
                                                takesFocus={index === place && openedByFocus}
                                                removable={removable}
                                                videosFirst={videosFirst}
                                                onLeft={onLeft}
                                                onClose={onClose}
                                                onMenu={onMenu}
                                            />
                                            :
                                            null
                                    }
                                    <ClosedTape
                                        item={item}
                                        episodes={episodes}
                                        shift={getShift(index, shown)}
                                        isOpen={index === place}
                                        isOut={isOut(index)}
                                        onRest={onRest}
                                        onLeave={onLeave}
                                        onOpen={onOpen}
                                    />
                                </Fragment>
                            );
                        })}
                        <div className={classNames(styles['edge'], styles['at-start'], { [styles['cut']]: isCutAt(0) })} />
                        <div className={classNames(styles['edge'], styles['at-end'], { [styles['cut']]: isCutAt(width) })} />
                    </div>
                    :
                    null
            }
            <div className={styles['board']} />
        </div>
    );
});

Shelf.displayName = 'Shelf';

export default Shelf;
