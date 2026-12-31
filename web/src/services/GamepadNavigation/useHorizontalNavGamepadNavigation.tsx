// Copyright (C) 2017-2026 Smart code 203358507

import { useEffect } from 'react';
import { useGamepad } from '../GamepadContext';
import useFullscreen from 'stremio/common/Fullscreen';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { getOverlay } from './useContentGamepadNavigation';

const useHorizontalNavGamepadNavigation = (gamepadHandlerId: string, onGoBack?: () => void) => {
    const gamepad = useGamepad();
    const routeActive = useRouteActive();
    const [,,,toggleFullscreen] = useFullscreen();

    useEffect(() => {
        if (!routeActive) return;

        const goBack = () => {
            const overlay = getOverlay(document.querySelector('.route-container:last-child'));
            if (overlay !== null) overlay.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
            else onGoBack?.();
        };

        const onFullscreen = toggleFullscreen as () => void;
        gamepad?.on('buttonY', gamepadHandlerId, onFullscreen);
        gamepad?.on('buttonB', gamepadHandlerId, goBack);

        return () => {
            gamepad?.off('buttonY', gamepadHandlerId, onFullscreen);
            gamepad?.off('buttonB', gamepadHandlerId, goBack);
        };
    }, [gamepad, gamepadHandlerId, onGoBack, toggleFullscreen, routeActive]);
};

export default useHorizontalNavGamepadNavigation;
