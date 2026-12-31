// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import { getMpvFontName } from './parseFont';
import useSubtitleFonts from './useSubtitleFonts';

const toBase64 = (data: ArrayBuffer) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([data]));
});

// In the desktop app, subtitles embedded in the video are drawn by mpv, which needs its own copy of the font.
const useShellSubtitleFont = (shell: Shell, selectedId: string) => {
    const { selected } = useSubtitleFonts(selectedId);
    const supported = shell.capabilities.subtitleFonts;

    useEffect(() => {
        if (!supported) return;
        if (selected === null) {
            shell.send('set-subtitle-font');
            return;
        }

        let cancelled = false;
        toBase64(selected.data)
            .then((data) => {
                if (!cancelled) shell.send('set-subtitle-font', { id: selected.id, name: getMpvFontName(selected.data, selected.fullName), data });
            })
            .catch((error) => console.error('SubtitleFonts', error));
        return () => {
            cancelled = true;
        };
    }, [supported, selected]);
};

export default useShellSubtitleFont;
