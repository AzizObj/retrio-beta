// Copyright (C) 2026 The Noir Authors

import { useTranslation } from 'react-i18next';
import { useSubtitleFontPicker } from 'stremio/common/SubtitleFonts';

const DEFAULT_OPTION = 'default';
const IMPORT_ACTION = 'action:import';
const REMOVE_ACTION = 'action:remove';

const useSubtitlesFontSelect = () => {
    const { t } = useTranslation();
    const { fonts, selected, busy, selectFont, importFonts, removeSelected } = useSubtitleFontPicker();

    return {
        options: [
            { value: DEFAULT_OPTION, label: t('SETTINGS_VIDEO_MODE_DEFAULT') },
            ...fonts.map(({ id, fullName }) => ({ value: id, label: fullName })),
            { value: IMPORT_ACTION, label: t('SUBTITLES_FONT_IMPORT') },
            ...(selected !== null ? [{ value: REMOVE_ACTION, label: t('SUBTITLES_FONT_REMOVE', { name: selected.fullName }) }] : []),
        ],
        value: selected?.id ?? DEFAULT_OPTION,
        title: selected?.fullName ?? t('SETTINGS_VIDEO_MODE_DEFAULT'),
        disabled: busy,
        onSelect: (value: string) => {
            if (value === IMPORT_ACTION) importFonts();
            else if (value === REMOVE_ACTION) removeSelected();
            else selectFont(fonts.find(({ id }) => id === value) ?? null);
        },
    };
};

export default useSubtitlesFontSelect;
