// Copyright (C) 2026 The Noir Authors

import type { LegalText, Words } from './types';
import privacy from './privacy';
import terms from './terms';

// The day of the newest change in one of the texts.
export const UPDATED = '2026-12-30';
// Where people reach us. Without an address, the pages do not show the part about it.
export const CONTACT = 'github.com/AzizObj/retrio-beta/issues';
// Where the source of this app is. Without an address, its row does not show.
export const SOURCE = 'https://github.com/AzizObj/retrio-beta';

const TEXTS = { privacy, terms };

export type LegalId = keyof typeof TEXTS;

export const isLegalId = (id: string | undefined): id is LegalId => id !== undefined && Object.prototype.hasOwnProperty.call(TEXTS, id);

export const getLegalText = (id: LegalId, language: string): Words => {
    const text: LegalText = TEXTS[id];
    return text[language as keyof LegalText] ?? text['en-US'];
};
