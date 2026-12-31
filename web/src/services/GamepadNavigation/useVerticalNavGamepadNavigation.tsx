// Copyright (C) 2017-2026 Smart code 203358507

import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import useRouteFocused from 'stremio/common/useRouteFocused';
import { useGamepad } from '../GamepadContext';

type Tab = { id: string, href: string };

// From page to page along the same tabs that the person sees.
const useVerticalGamepadNavigation = (tabs: Tab[], currentRoute: string) => {
    const gamepad = useGamepad();
    const navigate = useNavigate();
    const routeFocused = useRouteFocused();

    useEffect(() => {
        if (!routeFocused) return;

        const navigateTab = (direction: 'prev' | 'next') => {
            // The downloads have no tab of their own, and stand beside the library.
            const currentTab = currentRoute === 'downloads' ? 'library' : currentRoute;
            const currentIndex = tabs.findIndex(({ id }) => id === currentTab);
            if (currentIndex === -1) return;

            let nextIndex = currentIndex;
            if (direction === 'next') nextIndex = Math.min(currentIndex + 1, tabs.length - 1);
            if (direction === 'prev') nextIndex = Math.max(currentIndex - 1, 0);

            if (nextIndex !== currentIndex) {
                navigate(tabs[nextIndex].href);
            }
        };

        const onPrev = () => navigateTab('prev');
        const onNext = () => navigateTab('next');
        gamepad?.on('buttonLT', currentRoute, onPrev);
        gamepad?.on('buttonRT', currentRoute, onNext);

        return () => {
            gamepad?.off('buttonLT', currentRoute, onPrev);
            gamepad?.off('buttonRT', currentRoute, onNext);
        };
    }, [gamepad, tabs, currentRoute, navigate, routeFocused]);
};

export default useVerticalGamepadNavigation;
