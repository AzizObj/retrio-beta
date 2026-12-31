// Copyright (C) 2026 The Noir Authors

import { room } from './People/room';
import { toInterfaceLanguage } from './offeredLanguages';

const ENGLISH = 'en-US';

// The language of the last time. The core knows it too, but it starts later, and when it does not start at all the person still
// has to understand what the page says.
export const getStoredLanguage = () => {
    try {
        return toInterfaceLanguage(JSON.parse(room.getItem('profile') ?? '').settings.interfaceLanguage);
    } catch {
        return ENGLISH;
    }
};
