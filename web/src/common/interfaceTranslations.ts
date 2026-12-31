// Copyright (C) 2026 The Noir Authors

import type { BackendModule, ResourceKey } from 'i18next';
import english from 'stremio-translations/en-US.json';
import { translations as account } from './Account';
import { translations as animeUpscaler } from './AnimeUpscaler';
import { translations as backup } from './Backup';
import { translations as customAvatar } from './CustomAvatar';
import { translations as customInterface } from './CustomInterface';
import { translations as customThemes } from './CustomThemes';
import { translations as films } from './Films';
import { translations as firstStart } from './FirstStart';
import moving from './Moving/translations';
import { translations as onDevice } from './OnDevice';
import { translations as playerExtras } from './PlayerExtras';
import { translations as ratings } from './Ratings';
import { translations as sourceChoice } from './SourceChoice';
import { translations as subtitleFonts } from './SubtitleFonts';
import { translations as subtitleSync } from './SubtitleSync';
import sync from './Sync/translations';
import trakt from './Trakt/translations';
import { translations as watchProgress } from './WatchProgress';
import messages from './messageTranslations';
import screens from './screenTranslations';
import plain from './plainTranslations';
import settings from './settingsTranslations';
import details from '../routes/Details/translations';
import seekBar from '../routes/Player/ControlBar/SeekBar/translations';

const ENGLISH = 'en-US';

const OWN = [account, subtitleFonts, subtitleSync, animeUpscaler, customAvatar, customThemes, customInterface, watchProgress, films, ratings, playerExtras, sourceChoice, firstStart, moving, onDevice, backup, sync, trakt, details, seekBar, messages, screens, plain, settings];

const withOwn = (language: string, strings: ResourceKey): ResourceKey => Object.assign({}, strings, ...OWN.map((translations) => translations[language]));

// The official file writes the same word in two ways.
const writeAddOn = (strings: Record<string, string>): Record<string, string> => {
    return Object.fromEntries(Object.entries(strings).map(([key, text]) => [key, text.replace(/\b(a)ddon/gi, '$1dd-on')]));
};

// English is always there, because it stands in for every string that another language does not have.
export const resources = { [ENGLISH]: { translation: withOwn(ENGLISH, writeAddOn(english)) } };

type Files = Promise<{ default: Record<string, string> }[]>;

// The official file of a language leaves a part of the strings in English and has none of this build's own, so our
// file goes over it.
const FILES: Record<string, () => Files> = {
    'ar-AR': () => Promise.all([import('stremio-translations/ar-AR.json'), import('./arabic.json')]),
    'de-DE': () => Promise.all([import('stremio-translations/de-DE.json'), import('./languages/de-DE.json')]),
    'el-GR': () => Promise.all([import('stremio-translations/el-GR.json'), import('./languages/el-GR.json')]),
    'es-ES': () => Promise.all([import('stremio-translations/es-ES.json'), import('./languages/es-ES.json')]),
    'fr-FR': () => Promise.all([import('stremio-translations/fr-FR.json'), import('./languages/fr-FR.json')]),
    'it-IT': () => Promise.all([import('stremio-translations/it-IT.json'), import('./languages/it-IT.json')]),
    'nl-NL': () => Promise.all([import('stremio-translations/nl-NL.json'), import('./languages/nl-NL.json')]),
    'pl-PL': () => Promise.all([import('stremio-translations/pl-PL.json'), import('./languages/pl-PL.json')]),
    'pt-BR': () => Promise.all([import('stremio-translations/pt-BR.json'), import('./languages/pt-BR.json')]),
    'ru-RU': () => Promise.all([import('stremio-translations/ru-RU.json'), import('./languages/ru-RU.json')]),
    'tr-TR': () => Promise.all([import('stremio-translations/tr-TR.json'), import('./languages/tr-TR.json')]),
};

// A language is read only when somebody uses it.
export const languageLoader: BackendModule = {
    type: 'backend',
    init: () => undefined,
    read: (language, _namespace, callback) => {
        // Every object answers to some names that are not languages.
        const read = Object.prototype.hasOwnProperty.call(FILES, language) ? FILES[language] : undefined;
        if (read === undefined) {
            callback(new Error(`There is no language ${language}`), false);
            return;
        }

        read().then(
            ([{ default: official }, { default: ours }]) => callback(null, withOwn(language, { ...official, ...ours })),
            (error) => callback(error, false),
        );
    },
};
