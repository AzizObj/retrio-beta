// Copyright (C) 2026 The Noir Authors

import interfaceLanguages from './interfaceLanguages.json';

const ENGLISH = 'en-US';

// The languages a person can choose. The hidden ones keep their files, but nobody looks after their new strings.
export const offeredLanguages = interfaceLanguages.filter(({ hidden }) => hidden !== true);

// The core calls the languages by other names, and a profile can come from an app that has more of them, or from the
// time when a hidden one was offered.
export const toInterfaceLanguage = (code: string) => offeredLanguages.find(({ codes }) => codes.includes(code))?.codes[0] ?? ENGLISH;
