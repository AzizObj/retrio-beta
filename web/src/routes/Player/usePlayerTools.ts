// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMediaQuery, usePlatform } from 'stremio/common';
import { NARROW_BAR, PLAYER_BUTTONS, useCustomInterface, type PlayerButton } from 'stremio/common/CustomInterface';
import { useServices } from 'stremio/services';

type Menu = 'castDevices' | 'statistics' | 'speed' | 'upscaler' | 'subtitles' | 'audio' | 'options' | 'episodes';

// One button of the bar. Off the bar it is still with all the tools, where they are arranged.
export type Tool = {
    id: PlayerButton | 'previous' | 'more' | 'episodes' | 'fullscreen' | 'rewind' | 'forward',
    // What a person takes off the bar or puts back. The "more" button has none, because it always stays.
    button?: PlayerButton,
    icon: string,
    label: string,
    value?: string,
    onClick: () => void,
    // The menu that it opens.
    menu?: Menu,
    // False when this video or this computer does not have it.
    available?: boolean,
    disabled?: boolean,
    loading?: boolean,
    // On right now, and the bar marks it.
    inUse?: boolean,
    // Always in the bar of the small floating window.
    floating?: boolean,
    // Often pressed again, so the menu with all the tools stays open.
    repeats?: boolean,
};

const SCALES = {
    contain: { icon: 'video-scale-fit', name: 'PLAYER_SCALE_FIT' },
    cover: { icon: 'video-scale-crop', name: 'PLAYER_SCALE_CROP' },
    fill: { icon: 'video-scale-stretch', name: 'PLAYER_SCALE_STRETCH' },
};

type Props = {
    videoState: {
        volume: number | null,
        muted: boolean | null,
        playbackSpeed: number | null,
        videoScale: keyof typeof SCALES | null,
        audioTracks: unknown[] | null,
    },
    stream: unknown,
    episodes: string | null,
    fullscreen: boolean,
    canFullscreen: boolean,
    toggleFullscreen: () => void,
    seekable: boolean,
    seekStep: number,
    seekBy: (offset: number) => void,
    previousVideo: unknown,
    nextVideo: unknown,
    hasStatistics: boolean,
    subtitlesTracks: unknown[] | null,
    subtitlesLoading: boolean,
    shellCastSupported: boolean,
    pip: { supported: boolean, active: boolean, window: Window | null, toggle: () => void },
    upscaler: { available: boolean, active: boolean },
    onMuteRequested: () => void,
    onUnmuteRequested: () => void,
    onPreviousVideoRequested: () => void,
    onNextVideoRequested: () => void,
    onVideoScaleChanged: () => void,
    onToggleMenu: Record<Menu, () => void>,
};

const getVolumeIcon = (volume: number | null, muted: boolean | null) => {
    if (muted || volume === 0) return 'volume-mute';
    if (volume === null || isNaN(volume)) return 'volume-off';
    if (volume < 30) return 'volume-low';
    return volume < 70 ? 'volume-medium' : 'volume-high';
};

// The desktop app has a menu with the devices, a browser opens its own window for them.
const useCast = (shellCastSupported: boolean, onToggleMenu: () => void) => {
    const { chromecast } = useServices();
    const { shell } = usePlatform();
    const [chromecastActive, setChromecastActive] = useState<boolean>(() => chromecast.active);
    const supported = shell.active ? shellCastSupported : chromecastActive;

    useEffect(() => {
        const onStateChanged = () => setChromecastActive(chromecast.active);
        chromecast.on('stateChanged', onStateChanged);
        return () => chromecast.off('stateChanged', onStateChanged);
    }, [chromecast]);

    const onClick = useCallback(() => {
        if (!supported) return;
        if (shell.active) onToggleMenu();
        else chromecast.transport.requestSession();
    }, [supported, shell.active, onToggleMenu, chromecast]);

    return { disabled: !supported, onClick };
};

// Every tool of the player once, in the order of the bar. The person decides which ones are in the bar.
const usePlayerTools = ({
    videoState: { volume, muted, playbackSpeed, videoScale, audioTracks },
    stream,
    episodes,
    fullscreen,
    canFullscreen,
    toggleFullscreen,
    seekable,
    seekStep,
    seekBy,
    previousVideo,
    nextVideo,
    hasStatistics,
    subtitlesTracks,
    subtitlesLoading,
    shellCastSupported,
    pip,
    upscaler,
    onMuteRequested,
    onUnmuteRequested,
    onPreviousVideoRequested,
    onNextVideoRequested,
    onVideoScaleChanged,
    onToggleMenu,
}: Props) => {
    const { t } = useTranslation();
    const { removedButtons, buttonOrder } = useCustomInterface();
    const cast = useCast(shellCastSupported, onToggleMenu.castDevices);
    const narrow = useMediaQuery(NARROW_BAR);
    const scale = SCALES[videoScale ?? 'contain'];
    const hasNeighbours = previousVideo !== null || nextVideo !== null;

    const create = (button: PlayerButton, tool: Partial<Tool> & Pick<Tool, 'onClick'>): Tool => ({
        id: button,
        button,
        icon: PLAYER_BUTTONS[button].icon,
        label: t(PLAYER_BUTTONS[button].name),
        ...tool,
    });

    const tools: Tool[] = [
        create('volume', {
            value: volume === null ? undefined : (muted ? 0 : Math.round(volume)) + '%',
            icon: getVolumeIcon(volume, muted),
            label: t(muted ? 'PLAYER_UNMUTE' : 'PLAYER_MUTE'),
            disabled: typeof muted !== 'boolean',
            floating: true,
            repeats: true,
            onClick: muted ? onUnmuteRequested : onMuteRequested,
        }),
        // Both are there when one of them is, so the play button stays in the middle.
        create('next', {
            id: 'previous',
            icon: 'previous',
            label: t('UI_PLAYER_PREVIOUS'),
            available: hasNeighbours,
            disabled: previousVideo === null,
            floating: true,
            onClick: onPreviousVideoRequested,
        }),
        create('next', {
            label: t('UI_PLAYER_NEXT'),
            available: hasNeighbours,
            disabled: nextVideo === null,
            floating: true,
            onClick: onNextVideoRequested,
        }),
        create('pip', {
            icon: pip.active ? 'pip-exit' : 'pip-enter',
            label: t(pip.active ? 'PLAYER_EXIT_PICTURE_IN_PICTURE' : 'PLAYER_PICTURE_IN_PICTURE'),
            available: pip.supported,
            floating: true,
            onClick: pip.toggle,
        }),
        create('cast', {
            label: t('FILM_CAST'),
            menu: 'castDevices',
            disabled: cast.disabled,
            onClick: cast.onClick,
        }),
        create('statistics', {
            menu: 'statistics',
            available: hasStatistics,
            onClick: onToggleMenu.statistics,
        }),
        create('speed', {
            label: t('FILM_SPEED'),
            value: playbackSpeed === null ? undefined : playbackSpeed + '×',
            menu: 'speed',
            disabled: playbackSpeed === null,
            inUse: playbackSpeed !== null && playbackSpeed !== 1,
            onClick: onToggleMenu.speed,
        }),
        create('upscaler', {
            label: t('FILM_SHARPER'),
            menu: 'upscaler',
            available: upscaler.available,
            disabled: !stream,
            inUse: upscaler.active,
            onClick: onToggleMenu.upscaler,
        }),
        create('scale', {
            icon: scale.icon,
            value: t(scale.name),
            disabled: videoScale === null,
            floating: true,
            repeats: true,
            onClick: onVideoScaleChanged,
        }),
        create('subtitles', {
            menu: 'subtitles',
            disabled: !subtitlesTracks?.length,
            loading: subtitlesLoading,
            onClick: onToggleMenu.subtitles,
        }),
        create('audio', {
            label: t('FILM_SOUND'),
            menu: 'audio',
            disabled: !audioTracks?.length,
            onClick: onToggleMenu.audio,
        }),
        create('seek', {
            id: 'rewind',
            label: t('UI_PLAYER_REWIND'),
            disabled: !seekable,
            onClick: () => seekBy(-seekStep),
        }),
        create('seek', {
            id: 'forward',
            icon: 'seek-forward',
            label: t('UI_PLAYER_FORWARD'),
            disabled: !seekable,
            onClick: () => seekBy(seekStep),
        }),
        {
            id: 'episodes',
            icon: 'list',
            label: episodes ?? '',
            menu: 'episodes',
            // The handle at the side opens them. Only a small window over other programs has no place for it.
            available: episodes !== null && pip.active,
            onClick: onToggleMenu.episodes,
        },
        {
            id: 'more',
            icon: 'more-horizontal',
            label: t('MORE'),
            menu: 'options',
            disabled: !stream,
            floating: true,
            onClick: onToggleMenu.options,
        },
        {
            id: 'fullscreen',
            icon: fullscreen ? 'minimize' : 'maximize',
            label: t(fullscreen ? 'EXIT_FULLSCREEN' : 'ENTER_FULLSCREEN'),
            available: canFullscreen,
            onClick: toggleFullscreen,
        },
    ];
    // The tools without a place of their own, like the "…" button, stay after the others.
    const getPlace = ({ button }: Tool) => button !== undefined && buttonOrder.includes(button) ? buttonOrder.indexOf(button) : buttonOrder.length;
    const available = tools
        .filter(({ available }) => available !== false)
        .sort((a, b) => getPlace(a) - getPlace(b));

    const inBar = available.filter(({ button, id, floating }) => {
        if (pip.window !== null) return floating;
        if (pip.active && id === 'pip') return true;
        if (narrow && !['volume', 'subtitles', 'more', 'fullscreen', 'previous', 'next', 'rewind', 'forward'].includes(id)) return false;
        return !button || !removedButtons.includes(button);
    });
    // What the person took off the bar is with the other tools under "Arrange these buttons". Here is only what the
    // window has no room for. A small window over other programs has no such list, so there they are here.
    const more = available.filter((tool) => !inBar.includes(tool) && !tool.disabled &&
        (pip.active || !tool.button || !removedButtons.includes(tool.button)));
    return { available, inBar, more };
};

export default usePlayerTools;
