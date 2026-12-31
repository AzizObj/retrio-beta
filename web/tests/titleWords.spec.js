// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const fs = require('fs');
const loadSource = require('./loadSource');

const { withoutAddresses } = loadSource('src/common/format.ts');

describe('the words of a title', () => {
    it('have no address at their end', () => {
        expect(withoutAddresses('A boy is left at home. More on Letterboxd: https://letterboxd.com/film/home-alone/')).toBe('A boy is left at home.');
        expect(withoutAddresses('A boy is left at home. https://a.test/b')).toBe('A boy is left at home.');
        expect(withoutAddresses('One line.\nRead more here: http://a.test\nAnother line.')).toBe('One line.\nAnother line.');
    });

    it('lose none of their own before the address, and keep one that is a part of a sentence', () => {
        expect(withoutAddresses('They watch the sky for a signal More on Letterboxd: https://a.test')).toBe('They watch the sky for a signal');
        const words = 'The site https://a.test is hacked.';
        expect(withoutAddresses(words)).toBe(words);
    });

    it('stay as they are when there is no address', () => {
        const words = 'He wants more: money, power. Watch out.';
        expect(withoutAddresses(words)).toBe(words);
    });

    it('are none when nothing but an address was there', () => {
        ['', '  ', null, undefined, 'https://a.test'].forEach((words) => expect(withoutAddresses(words)).toBe(null));
    });
});

describe('the next episode', () => {
    it('waits for a press once the person said not now', () => {
        const player = fs.readFileSync('src/routes/Player/Player.js', 'utf8');
        expect(player).toMatch(/player\.nextVideo !== null && settings\.bingeWatching && !nextVideoPopupDismissed/);
        expect(player).toMatch(/isTime: played && prepareNext && !nextVideoPopupDismissed/);
    });
});
