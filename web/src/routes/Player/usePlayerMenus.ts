// Copyright (C) 2026 The Noir Authors

import { useCallback, useMemo, useState } from 'react';

type Menu = 'options' | 'subtitles' | 'audio' | 'speed' | 'upscaler' | 'episodes' |
    'statistics' | 'castDevices' | 'customize' | 'liveSync';

// A shortcut can open a different tool while another one is active. Keep only
// one selection, and ignore late close requests from a previous tool.
const usePlayerMenus = () => {
    const [activeMenu, setActive] = useState<Menu | null>(null);
    const closeMenus = useCallback(() => setActive(null), []);
    const actions = useMemo(() => {
        const close = (name: Menu) => () => setActive((current) => current === name ? null : current);
        const toggle = (name: Menu) => () => setActive((current) => current === name ? null : name);
        return {
            closeSubtitlesMenu: close('subtitles'),
            closeAudioMenu: close('audio'),
            closeSpeedMenu: close('speed'),
            closeUpscalerMenu: close('upscaler'),
            closeStatisticsMenu: close('statistics'),
            closeCastDevicesMenu: close('castDevices'),
            toggleAudioMenu: toggle('audio'),
            toggleSideDrawer: toggle('episodes'),
            toggleSpeedMenu: toggle('speed'),
            toggleSubtitlesMenu: toggle('subtitles'),
            toggleUpscalerMenu: toggle('upscaler'),
            toggleStatisticsMenu: toggle('statistics'),
            toggleOptionsMenu: toggle('options'),
            toggleCastDevicesMenu: toggle('castDevices'),
            openLiveSyncMenu: () => setActive('liveSync'),
            openStatisticsMenu: () => setActive('statistics'),
            openCustomizeMenu: () => setActive('customize'),
            openOptionsMenu: () => setActive('options'),
        };
    }, []);
    return { activeMenu, closeMenus, ...actions };
};

export default usePlayerMenus;
