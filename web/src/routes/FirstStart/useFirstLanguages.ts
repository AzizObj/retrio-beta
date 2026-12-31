// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import useProfile from 'stremio/common/useProfile';
import useSettings from 'stremio/common/useSettings';
import { FIRST_LANGUAGES, areLanguagesSet, keepLanguages } from 'stremio/common/FirstStart';
import { toInterfaceLanguage } from 'stremio/common/offeredLanguages';

const ARABIC = { lang: 'ar', name: 'العربية', code: 'ar-AR' };
const ENGLISH = { lang: 'en', name: 'English', code: 'en-US' };

// One press turns the interface to the other language. The subtitles stay as they are.
const useFirstLanguages = () => {
    const { settings } = useProfile();
    const [, update] = useSettings();
    const isArabic = toInterfaceLanguage(settings.interfaceLanguage) === ARABIC.code;

    useEffect(() => {
        if (areLanguagesSet()) return;
        update(FIRST_LANGUAGES);
        keepLanguages();
    }, []);

    const other = isArabic ? ENGLISH : ARABIC;
    return {
        subtitles: settings.subtitlesLanguage === 'ara' ? 'ARA' : 'ENG',
        other,
        turn: () => update({ interfaceLanguage: other.code }),
    };
};

export default useFirstLanguages;
