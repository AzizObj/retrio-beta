// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import useProfile from 'stremio/common/useProfile';
import useSettings from 'stremio/common/useSettings';
import { areLanguagesSet, getLanguages, keepLanguages } from 'stremio/common/FirstStart';
import { toInterfaceLanguage } from 'stremio/common/offeredLanguages';

const ARABIC = { lang: 'ar', name: 'العربية', code: 'ar-AR' };
const ENGLISH = { lang: 'en', name: 'English', code: 'en-US' };

// The languages of the app follow Windows at first, and one press turns the interface to the other one.
const useFirstLanguages = () => {
    const { settings } = useProfile();
    const [, update] = useSettings();
    const isArabic = toInterfaceLanguage(settings.interfaceLanguage) === ARABIC.code;

    useEffect(() => {
        if (areLanguagesSet()) return;
        update(getLanguages(navigator.languages));
        keepLanguages();
    }, []);

    const other = isArabic ? ENGLISH : ARABIC;
    return {
        subtitles: settings.subtitlesLanguage === 'ara' ? 'ARA' : 'ENG',
        other,
        // Whoever wants the app in Arabic reads the subtitles in it too. Back in English they are what they were.
        turn: () => update({ interfaceLanguage: other.code, subtitlesLanguage: isArabic ? getLanguages(navigator.languages).subtitlesLanguage : 'ara' }),
    };
};

export default useFirstLanguages;
