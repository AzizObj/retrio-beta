// Copyright (C) 2026 The Noir Authors

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import FocusLock from 'react-focus-lock';
import { useGamepad } from 'stremio/services';

type Props = {
    className?: string,
    title: string,
    onClose: () => void,
    children: React.ReactNode,
};

// A guide over the whole app. The keyboard and the gamepad stay in it until it is closed, and then go on from where they were.
const Guide = ({ className, title, onClose, children }: Props) => {
    const gamepad = useGamepad();

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation(); // What the guide lies over stays open.
            onClose();
        };

        gamepad?.lock('gamepad-');
        gamepad?.on('buttonB', 'gamepad-guide', onClose);
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            window.removeEventListener('keydown', onKeyDown, true);
            gamepad?.off('buttonB', 'gamepad-guide');
            gamepad?.unlock();
        };
    }, [gamepad, onClose]);

    return createPortal((
        <FocusLock
            returnFocus={{ preventScroll: true }}
            className={className}
            lockProps={{ 'role': 'dialog', 'aria-modal': true, 'aria-label': title, 'data-gamepad-modal': '', 'data-closes-first': '' } as React.HTMLAttributes<HTMLDivElement>}
        >
            {children}
        </FocusLock>
    ), document.body);
};

export default Guide;
