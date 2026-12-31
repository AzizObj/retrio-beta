// Copyright (C) 2026 The Noir Authors

const { drawn } = require('../src/components/Icon/icons.json');
const loadSource = require('./loadSource');

const { PLAYER_BUTTONS, PLAYER_BUTTON_IDS, MOVABLE_BUTTON_IDS, cleanButtons, cleanButtonOrder, moveButton } = loadSource('src/common/CustomInterface/playerButtons.ts');
const { default: translations } = loadSource('src/common/CustomInterface/translations.ts');
const official = require('stremio-translations/en-US.json');
const { default: upscaler } = loadSource('src/common/AnimeUpscaler/translations.ts');

describe('the buttons of the player bar', () => {
    it('reads only buttons that this version knows', () => {
        expect(cleanButtons(['cast', 'from-another-version', 'volume', 'cast'])).toEqual(['volume', 'cast']);
        expect(cleanButtons(undefined)).toEqual([]);
        expect(cleanButtons('cast')).toEqual([]);
        expect(cleanButtons({ cast: true })).toEqual([]);
    });

    it('keeps the saved order, and puts new buttons at the end', () => {
        const saved = ['subtitles', 'gone', 'volume', 'cast', 'subtitles'];
        const rest = MOVABLE_BUTTON_IDS.filter((id) => id !== 'subtitles' && id !== 'cast');
        expect(cleanButtonOrder(saved)).toEqual(['subtitles', 'cast', ...rest]);
        expect(cleanButtonOrder(undefined)).toEqual(MOVABLE_BUTTON_IDS);
        expect(cleanButtonOrder({ cast: true })).toEqual(MOVABLE_BUTTON_IDS);
    });

    it('moves a button to the place of another one, in both directions', () => {
        expect(moveButton(['speed', 'scale', 'subtitles'], 'subtitles', 'scale')).toEqual(['speed', 'subtitles', 'scale']);
        expect(moveButton(['speed', 'scale', 'subtitles'], 'speed', 'scale')).toEqual(['scale', 'speed', 'subtitles']);
        // The upscaler is hidden on devices that cannot use it. One press still passes the next visible button.
        expect(moveButton(['speed', 'upscaler', 'scale'], 'scale', 'speed')).toEqual(['scale', 'speed', 'upscaler']);
        expect(moveButton(['speed', 'upscaler', 'scale'], 'speed', 'scale')).toEqual(['upscaler', 'scale', 'speed']);
    });

    it('leaves the order alone when a button is not in it', () => {
        expect(moveButton(['speed', 'scale'], 'volume', 'scale')).toEqual(['speed', 'scale']);
        expect(moveButton(['speed', 'scale'], 'scale', 'volume')).toEqual(['speed', 'scale']);
    });

    it('has a symbol and a name for every button', () => {
        const names = { ...official, ...translations['en-US'], ...upscaler['en-US'] };
        PLAYER_BUTTON_IDS.forEach((id) => {
            expect(drawn).toHaveProperty([PLAYER_BUTTONS[id].icon]);
            expect(names).toHaveProperty([PLAYER_BUTTONS[id].name]);
        });
    });
});
