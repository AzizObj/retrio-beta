// Copyright (C) 2026 The Noir Authors

import { useMemo, useSyncExternalStore } from 'react';
import type { SubtitleFont } from './database';
import { getFonts, subscribe } from './fonts';

// Rest of the stack covers characters the imported font does not have.
const FALLBACK_FONTS = '\'PlusJakartaSans\', \'Arial\', \'Helvetica\', \'TwemojiFlags\', sans-serif';

const getSubtitleFontFamily = ({ id }: SubtitleFont) => `'${id}', ${FALLBACK_FONTS}`;

const useSubtitleFonts = (selectedId: string) => {
    const fonts = useSyncExternalStore(subscribe, getFonts);
    const selected = useMemo(() => fonts.find(({ id }) => id === selectedId) ?? null, [fonts, selectedId]);
    const fontFamily = selected !== null ? getSubtitleFontFamily(selected) : undefined;

    return { fonts, selected, fontFamily };
};

export { getSubtitleFontFamily };
export default useSubtitleFonts;
