// Copyright (C) 2026 The Noir Authors

import { find, toCode } from './languages';
import { LOCAL_SUBTITLES_LANGUAGE } from './CONSTANTS';

// The app has subtitles in these languages only.
const SUBTITLE_LANGUAGES = ['eng', 'ara'];

// What a track is called when its file does not say the language.
const UNNAMED = /^\s*(track ?\d+|und|unknown)?\s*$/i;

// A file of the person is theirs whatever it holds, and a track with no language may well be one of the two.
const hasSubtitleLanguage = ({ lang }: { lang: string }) =>
    lang === LOCAL_SUBTITLES_LANGUAGE || UNNAMED.test(lang ?? '') || SUBTITLE_LANGUAGES.includes(toCode(lang));

// The language of a setting. A profile can come from an app that has more of them.
const toSubtitleLanguage = (code: string | null) => {
    const known = code !== null ? find(code)?.code : undefined;
    return known !== undefined && SUBTITLE_LANGUAGES.includes(known) ? known : null;
};

export { SUBTITLE_LANGUAGES, hasSubtitleLanguage, toSubtitleLanguage };
