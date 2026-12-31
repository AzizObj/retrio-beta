// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getLargestScale } from './interfaceScale';

const subscribe = (onChange: () => void) => {
    window.addEventListener('resize', onChange);
    return () => window.removeEventListener('resize', onChange);
};

// The size of the window itself. The inner size changes with the scale.
const read = () => getLargestScale(window.outerWidth || window.innerWidth, window.outerHeight || window.innerHeight, window.screen.width);

const readScreen = () => window.screen.width;

// The screen that the window is on. It says how large the letters of a full window are.
const useScreenWidth = () => useSyncExternalStore(subscribe, readScreen);

// How far the interface can grow in the window as it is now.
const useLargestScale = () => useSyncExternalStore(subscribe, read);

export { useScreenWidth };
export default useLargestScale;
