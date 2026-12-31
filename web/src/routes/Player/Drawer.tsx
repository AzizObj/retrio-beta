// Copyright (C) 2026 The Noir Authors

import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import classNames from 'classnames';
import styles from './Drawer.less';

type Props = {
    title: string,
    onTall: (tall: boolean) => void,
    container?: HTMLElement,
    // It slides in from the side.
    side?: boolean,
    // It was closed, and slides out.
    leaving?: boolean,
    children: React.ReactNode,
};

const Drawer = ({ title, side, leaving, children, container, onTall }: Props) => {
    const panel = useRef<HTMLElement>(null);
    useLayoutEffect(() => {
        if (leaving) return;
        const element = panel.current!;
        const doc = element.ownerDocument;
        const previous = doc.activeElement;
        const first = element.querySelector<HTMLElement>('[data-sync-action][tabindex="0"]') ??
            element.querySelector<HTMLElement>('[tabindex="0"]:not(.disabled), button:enabled');
        // The outline is for somebody who came here with the keys. With nothing chosen before, the browser knows best.
        (first ?? element).focus({ preventScroll: true, focusVisible: previous === null || previous === doc.body ? undefined : previous.matches(':focus-visible') });
        return () => {
            if (element.contains(doc.activeElement) && previous instanceof HTMLElement) previous.focus({ preventScroll: true });
        };
    }, [leaving]);
    useLayoutEffect(() => {
        if (container) return;
        const element = panel.current!;
        const measure = () => onTall(element.getBoundingClientRect().top < 6 * parseFloat(getComputedStyle(document.documentElement).fontSize));
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        if (element.parentElement) observer.observe(element.parentElement);
        measure();
        return () => {
            observer.disconnect();
            onTall(false);
        };
    }, [container, onTall]);
    const drawer = (
        <aside
            ref={panel}
            className={classNames(styles['drawer'], { [styles['side']]: side, [styles['leaving']]: leaving, [styles['mini']]: !!container })}
            role={'dialog'}
            aria-label={title}
            tabIndex={-1}
            // Nobody can reach it while it slides out.
            {...(leaving ? { 'inert': '' } : null)}
            onMouseDown={(event) => event.stopPropagation()}
        >
            {children}
        </aside>
    );
    return container ? createPortal(drawer, container) : drawer;
};

export default Drawer;
