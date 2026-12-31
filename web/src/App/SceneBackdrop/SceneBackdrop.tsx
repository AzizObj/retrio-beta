// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { useLocation } from 'react-router';
import { useCustomInterface } from 'stremio/common/CustomInterface';
import { useCustomThemes, type Look } from 'stremio/common/CustomThemes';
import SceneLayer from './SceneLayer';
import styles from './SceneBackdrop.less';

// Every page looks at a different height of the scene, so going from one to another moves the view.
const VIEWS: [string, number][] = [
    ['/search', 0.1],
    ['/discover', 0.2],
    ['/library', 0.35],
    ['/continuewatching', 0.35],
    ['/downloads', 0.35],
    ['/calendar', 0.5],
    ['/detail', 0.5],
    ['/addons', 0.65],
    ['/settings', 0.8],
];

const CROSSFADE = 900;

const getView = (pathname: string) => VIEWS.find(([path]) => pathname.startsWith(path))?.[1] ?? 0;

// The scene of the theme, behind all the pages.
const SceneBackdrop = () => {
    const { pathname } = useLocation();
    const { look } = useCustomThemes();
    const { options: { motion } } = useCustomInterface();
    const ref = useRef<HTMLDivElement>(null);
    const [shown, setShown] = useState<Look>(look);

    // The scene that leaves stays under the new one until it is covered.
    const leaving = shown.scene !== look.scene ? shown : null;

    useEffect(() => {
        if (leaving === null) {
            setShown(look);
            return;
        }
        const timeout = setTimeout(() => setShown(look), CROSSFADE);
        return () => clearTimeout(timeout);
    }, [look, leaving]);

    // The player has the video behind the page.
    const visible = !pathname.startsWith('/player');

    useEffect(() => {
        if (!visible) return;

        const view = motion === 'off' ? 0 : getView(pathname);
        const move = (position: number) => ref.current?.style.setProperty('--view', position.toFixed(4));
        move(view);
        if (motion === 'off') return;

        const onScroll = ({ target }: Event) => {
            // Only the main list of the page moves the view, not a menu or a row.
            if (target instanceof HTMLElement && target.clientHeight > innerHeight * 0.5 && target.clientWidth > innerWidth * 0.4) {
                move(view + (1 - view) * (1 - Math.exp(-target.scrollTop / (innerHeight * 1.8))));
            }
        };
        document.addEventListener('scroll', onScroll, { capture: true, passive: true });
        return () => document.removeEventListener('scroll', onScroll, { capture: true });
    }, [pathname, visible, motion]);

    if (!visible) return null;

    const className = classNames(styles['scene-backdrop'], {
        [styles['faint']]: pathname.startsWith('/detail'),
        // People read and choose on all the other pages, so the scene between the words is quieter.
        [styles['quiet']]: !pathname.startsWith('/detail') && !pathname.startsWith('/intro') && pathname !== '/move',
    });

    return (
        <div ref={ref} className={className} aria-hidden={true}>
            {leaving !== null && <SceneLayer key={leaving.scene} look={leaving} moving={false} particles={false} />}
            <SceneLayer key={look.scene} look={look} moving={motion !== 'off'} particles={motion === 'full'} />
            <div className={styles['veil']} />
        </div>
    );
};

export default SceneBackdrop;
