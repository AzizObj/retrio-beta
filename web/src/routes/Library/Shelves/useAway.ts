// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useMemo, useRef } from 'react';

// In milliseconds: long enough to come back to it, or to go around something on the way.
const AWAY = 900;

// Tells once nobody is at an element anymore: the mouse has left it, or never came, and no menu of it is open. The focus of
// the keyboard holds it, as long as the person did not leave with the mouse after the last key. A finger leaves nothing behind
// that could go away, so there it says nothing.
const useAway = (ref: React.RefObject<HTMLElement>, enabled: boolean, atOnce: boolean, onAway: () => void) => {
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const held = useRef(false);
    const leftByMouse = useRef(false);
    const mouse = useRef({ x: 0, y: 0 });
    const latest = useRef({ enabled, onAway });
    latest.current = { enabled, onAway };

    const start = useCallback(() => {
        if (timer.current !== null) clearTimeout(timer.current);
        if (!window.matchMedia('(hover: hover)').matches) return;
        timer.current = setTimeout(() => {
            timer.current = null;
            const element = ref.current;
            const isThere = element === null || element.matches(':hover') || (!leftByMouse.current && element.querySelector(':focus-visible') !== null);
            if (latest.current.enabled && !held.current && !isThere) latest.current.onAway();
        }, AWAY);
    }, [ref]);

    // It can open away from the mouse that asked for it.
    useEffect(() => {
        if (enabled && atOnce) start();
        return () => {
            if (timer.current !== null) clearTimeout(timer.current);
        };
    }, [enabled, atOnce, start]);

    return useMemo(() => ({
        hold: () => {
            held.current = true;
            // The menu covers the page, so nothing tells of the mouse that leaves while it is open.
            if (ref.current?.matches(':hover')) leftByMouse.current = true;
        },
        release: () => {
            held.current = false;
            start();
        },
        handlers: {
            onBlur: start,
            // Escape only closes the menu, and is no sign that the person goes on with the keyboard.
            onKeyDown: ({ key }: React.KeyboardEvent) => {
                if (key !== 'Escape') leftByMouse.current = false;
            },
            onPointerMove: ({ clientX, clientY, currentTarget, target }: React.PointerEvent) => {
                // The open menu is a child of the element for React, and lies over the whole page.
                if (!currentTarget.contains(target as Node)) return;
                leftByMouse.current = false;
                mouse.current = { x: clientX, y: clientY };
            },
            // An element that moves away from a mouse that stands still was not left by it.
            onPointerLeave: ({ clientX, clientY }: React.PointerEvent) => {
                if (clientX !== mouse.current.x || clientY !== mouse.current.y) leftByMouse.current = true;
                start();
            },
        },
    }), [ref, start]);
};

export default useAway;
