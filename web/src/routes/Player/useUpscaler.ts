// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePlatform } from 'stremio/common';
import { type Mode, isAnimation, readMode, saveMode } from 'stremio/common/AnimeUpscaler';

// What the desktop app answers, from `upscaler/mod.rs`.
export type UpscalerState = {
    mode: Mode,
    status: 'off' | 'waiting' | 'preparing' | 'active' | 'fits' | 'slow' | 'failed',
    // The graphics card could not keep up with the best shaders of the mode.
    lighter: boolean,
    // The heights of the video before and after.
    from: number | null,
    to: number | null,
};

const useUpscaler = (metaItem: MetaItemPreview | null, stream: unknown) => {
    const { shell } = usePlatform();
    const available = shell.active && shell.capabilities.upscaler;
    const animation = useMemo(() => isAnimation(metaItem), [metaItem]);
    const [saved, setSaved] = useState(readMode);
    // The networks know only drawings, so for everything else the choice ends with the video.
    const [once, setOnce] = useState<{ stream: unknown, mode: Mode } | null>(null);
    const [state, setState] = useState<UpscalerState | null>(null);
    const mode = animation ? saved : once !== null && once.stream === stream ? once.mode : 'off';

    const onChoose = useCallback((mode: Mode) => {
        if (animation) {
            setSaved(mode);
            saveMode(mode);
        } else {
            setOnce({ stream, mode });
        }
        // Also for the same mode again: the graphics card may have time for it now.
        shell.send('mpv-set-upscaler', [mode, true]);
    }, [animation, stream, shell.send]);

    const onCompare = useCallback((on: boolean) => {
        shell.send('mpv-compare-upscaler', on);
    }, [shell.send]);

    useEffect(() => {
        if (!available) return;

        shell.on('upscaler-state', setState);
        return () => shell.off('upscaler-state', setState);
    }, [available, shell.on, shell.off]);

    useEffect(() => {
        if (available) shell.send('mpv-set-upscaler', [mode, false]);
    }, [available, mode, stream, shell.send]);

    useEffect(() => {
        if (available) return () => shell.send('mpv-set-upscaler', ['off', false]);
    }, [available, shell.send]);

    // An answer for the mode before says nothing about this one.
    const answer = state?.mode === mode ? state : null;

    return {
        available,
        active: answer?.status === 'active',
        menuProps: {
            mode,
            state: answer,
            animation,
            onChoose,
            onCompare,
        },
    };
};

export default useUpscaler;
