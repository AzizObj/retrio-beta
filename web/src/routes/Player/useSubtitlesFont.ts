// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import { addFontToWindow, useSubtitleFonts } from 'stremio/common/SubtitleFonts';

const useSubtitlesFont = (selectedId: string, pictureInPictureWindow: (Window & typeof globalThis) | null) => {
    const { selected, fontFamily } = useSubtitleFonts(selectedId);

    // Subtitles embedded in the video are drawn by the browser and only follow ::cue rules.
    useEffect(() => {
        if (fontFamily === undefined) return;

        const documents = [document, ...(pictureInPictureWindow !== null ? [pictureInPictureWindow.document] : [])];
        const styleElements = documents.map((target) => {
            const styleElement = target.createElement('style');
            styleElement.textContent = `video::cue { font-family: ${fontFamily}; }`;
            return target.head.appendChild(styleElement);
        });
        return () => styleElements.forEach((styleElement) => styleElement.remove());
    }, [fontFamily, pictureInPictureWindow]);

    useEffect(() => {
        if (selected !== null && pictureInPictureWindow !== null) {
            addFontToWindow(selected, pictureInPictureWindow);
        }
    }, [selected, pictureInPictureWindow]);

    return fontFamily;
};

export default useSubtitlesFont;
