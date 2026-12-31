// Copyright (C) 2026 The Noir Authors

/* global describe, expect, test */

const loadSource = require('./loadSource');

const { default: AutoSync } = loadSource('src/routes/Player/SubtitlesMenu/AutoSync/AutoSync.tsx', {
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    'stremio/components/Button': 'button',
    '../../art/moment-auto-sync.svg': 'wave.svg',
});

const getWords = (element) => {
    if (typeof element === 'string') return [element];
    if (Array.isArray(element)) return element.flatMap(getWords);
    return element?.props ? getWords(element.props.children) : [];
};
const wordsOf = (state, progress = null) => getWords(AutoSync.type({ state, progress, enabled: true, onClick: () => undefined }));

describe('the menu of the automatic sync', () => {
    test('says under the button what goes on in every state', () => {
        const hints = { 'idle': 'FILM_SYNC_HINT', 'preparing': 'FILM_SYNC_GOES_ON', 'syncing': 'FILM_SYNC_GOES_ON', 'synced': 'FILM_SYNCED', 'in-sync': 'FILM_MATCH', 'inside': 'FILM_INSIDE', 'no-match': 'FILM_MISMATCH', 'unsure': 'FILM_SYNC_UNSURE', 'error': 'SUBTITLE_SYNC_FAILED' };
        for (const [state, hint] of Object.entries(hints)) expect(wordsOf(state).at(-1)).toBe(hint);
    });

    test('tells nobody to press once when the button takes something back', () => {
        expect(wordsOf('synced')).toEqual(['FILM_UNDO', 'FILM_SYNCED']);
        expect(wordsOf('syncing', 40)).toEqual(['FILM_STOP 40%', 'FILM_SYNC_GOES_ON']);
    });

    test('has all of its words in both languages', () => {
        const words = ['src/common/CustomThemes/translations.ts', 'src/common/SubtitleSync/translations.ts'].filter((file) => require('fs').existsSync(require('path').join(__dirname, '..', file)))
            .map((file) => require('fs').readFileSync(require('path').join(__dirname, '..', file), 'utf8')).join('');
        for (const key of ['FILM_SYNC_HINT', 'FILM_SYNC_GOES_ON', 'FILM_SYNCED', 'FILM_MATCH', 'FILM_INSIDE', 'FILM_MISMATCH', 'FILM_SYNC_UNSURE']) expect(words.split(`${key}: `).length - 1).toBe(2);
    });
});
