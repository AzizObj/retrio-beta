// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getLook, getState, subscribe } from './customThemes';

const useCustomThemes = () => {
    const { theme, oled } = useSyncExternalStore(subscribe, getState);
    return { theme, oled, look: getLook(theme, oled) };
};

export default useCustomThemes;
