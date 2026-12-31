// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef, useState } from 'react';
import { useCore } from 'stremio/core';
import { hasText } from 'stremio/common/addonMeta';
import { decodePicture, prepareDetails, type Addons } from './preparePeek';

type Phase = 'idle' | 'waiting' | 'open';

// The mouse rests this long on a poster before its card comes: a mouse that still moves, on its way across the row
// or to a button of the poster, brings none.
const OPEN_DELAY = 450;
// Details that are late get this much longer, then the card opens with what it has: it may grow when they come.
const DETAILS_WAIT = 1500;
// A wide picture that is late gets this much longer: the poster stands in for it, and it fades in when it comes.
const PICTURE_WAIT = 250;
// The time to move from the poster into the card, or back, without it closing.
const CLOSE_DELAY = 140;

// What the card waits for in one visit of the poster.
type Visit = {
    rested: boolean,
    details: boolean,
    picture: boolean,
    // The short wait for the picture has started.
    pictureWait: boolean,
    timers: number[],
};

const newVisit = (): Visit => ({ rested: false, details: false, picture: false, pictureWait: false, timers: [] });

const clearTimer = (timer: React.MutableRefObject<number | null>) => {
    if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
    }
};

// The card of a poster, for the mouse only: a touch or a pen opens the title, as before. It gets ready while the
// mouse comes to rest, so it opens at its full size at once, with nothing that grows or jumps after.
const usePeek = (item: MetaItemPreviewCatalogsWithExtra | null | undefined) => {
    const core = useCore();
    const enabled = item !== undefined && item !== null;
    const [phase, setPhase] = useState<Phase>('idle');
    const current = useRef<Phase>('idle');
    // The rest of the mouse starts again with each move; the details and the picture are asked for once a visit.
    const restTimer = useRef<number | null>(null);
    const closeTimer = useRef<number | null>(null);
    const visit = useRef<Visit>(newVisit());

    const go = useCallback((next: Phase) => {
        current.current = next;
        setPhase(next);
    }, []);
    const endVisit = useCallback(() => {
        clearTimer(restTimer);
        visit.current.timers.forEach((timer) => window.clearTimeout(timer));
        visit.current = newVisit();
    }, []);
    const close = useCallback(() => {
        clearTimer(closeTimer);
        endVisit();
        if (current.current !== 'idle') go('idle');
    }, [endVisit, go]);

    const openIfReady = useCallback((of: Visit) => {
        if (of !== visit.current || current.current !== 'waiting') return;
        if (!of.rested || !of.details) return;
        if (!of.picture) {
            // The picture gets a short while more, from the time that all else is ready.
            if (!of.pictureWait) {
                of.pictureWait = true;
                of.timers.push(window.setTimeout(() => {
                    of.picture = true;
                    openIfReady(of);
                }, PICTURE_WAIT));
            }
            return;
        }
        endVisit();
        go('open');
    }, [endVisit, go]);

    const prepare = useCallback((of: Visit) => {
        if (item === undefined || item === null) return;
        const addons = () => core.transport.getState('ctx').then((ctx) => (ctx as { profile: { addons?: Addons } }).profile.addons ?? []);
        of.timers.push(window.setTimeout(() => {
            of.details = true;
            of.picture = true;
            openIfReady(of);
        }, OPEN_DELAY + DETAILS_WAIT));
        prepareDetails(item, addons).catch(() => null).then((background) => {
            of.details = true;
            openIfReady(of);
            return hasText(background) ? decodePicture(background) : undefined;
        }).then(() => {
            of.picture = true;
            openIfReady(of);
        });
    }, [item, core, openIfReady]);

    // For the mouse coming onto the poster and for each move on it: the wait starts again from where it rests.
    const onPosterPoint = useCallback((event: React.PointerEvent) => {
        if (!enabled || event.pointerType !== 'mouse') return;
        clearTimer(closeTimer);
        if (current.current === 'open') return;
        if (current.current !== 'waiting') {
            go('waiting');
            prepare(visit.current);
        }
        const of = visit.current;
        of.rested = false;
        clearTimer(restTimer);
        restTimer.current = window.setTimeout(() => {
            restTimer.current = null;
            of.rested = true;
            openIfReady(of);
        }, OPEN_DELAY);
    }, [enabled, go, prepare, openIfReady]);
    const onCardEnter = useCallback(() => clearTimer(closeTimer), []);
    const onLeave = useCallback(() => {
        if (current.current === 'waiting') {
            close();
        } else if (current.current === 'open') {
            clearTimer(closeTimer);
            closeTimer.current = window.setTimeout(() => {
                closeTimer.current = null;
                go('idle');
            }, CLOSE_DELAY);
        }
    }, [close, go]);

    // Scrolling, a key, or leaving the window closes the card or stops it from coming: the poster under the mouse
    // is not the one it was waiting for anymore.
    useEffect(() => {
        if (phase === 'idle') return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape' || current.current === 'waiting') close();
        };
        window.addEventListener('scroll', close, { capture: true, passive: true });
        window.addEventListener('wheel', close, { passive: true });
        window.addEventListener('keydown', onKey);
        window.addEventListener('blur', close);
        return () => {
            window.removeEventListener('scroll', close, { capture: true });
            window.removeEventListener('wheel', close);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('blur', close);
        };
    }, [phase, close]);

    useEffect(() => close, [close]);

    return { open: phase === 'open', close, onPosterPoint, onCardEnter, onLeave };
};

export default usePeek;
