// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { formatEpisodeLine, getEpisodeName, getEpisodeParts, getOwnEpisodeName } = loadSource('src/common/format.ts');
const t = (key, { season, episode }) => key === 'CALENDAR_EPISODE' ? `الحلقة ${episode}` : `م${season} ح${episode}`;
const video = (title, more) => ({ id: 'tt1:1:7', season: 1, episode: 7, title, ...more });

describe('the name of an episode', () => {
    it('is its own when it has one', () => {
        expect(getEpisodeName(video('You Win or You Die'), t)).toBe('You Win or You Die');
        // Another number than its own is a name.
        expect(getEpisodeName(video('Episode 12'), t)).toBe('Episode 12');
        expect(getEpisodeName(video('Tbilisi'), t)).toBe('Tbilisi');
    });

    it('is its number in the language of the app when nobody knows its name', () => {
        ['TBA', 'tbd', '', ' ', null, undefined, 'Episode 7', 'Episode #1.7'].forEach((title) => {
            expect(getOwnEpisodeName(video(title))).toBe(null);
            expect(getEpisodeName(video(title), t)).toBe('الحلقة 7');
            expect(formatEpisodeLine(video(title), t)).toBe('م1 ح7');
        });
    });

    it('stays as it is for a video without a number', () => {
        const extra = { season: undefined, episode: undefined };
        expect(getEpisodeName(video('TBA', extra), t)).toBe('TBA');
        expect(getEpisodeName(video('', extra), t)).toBe('tt1:1:7');
        expect(formatEpisodeLine(video('The Film', extra), t)).toBe('The Film');
    });

    it('has its number and its name apart, and nothing where both are missing', () => {
        const extra = { season: undefined, episode: undefined };
        expect(getEpisodeParts(video('Pilot'), t)).toEqual(['م1 ح7', 'Pilot']);
        expect(getEpisodeParts(video('TBA'), t)).toEqual(['م1 ح7']);
        expect(getEpisodeParts(video('The Film', extra), t)).toEqual(['The Film']);
        expect(getEpisodeParts(video('', extra), t)).toEqual([]);
        expect(formatEpisodeLine(video('', extra), t)).toBe('');
    });
});
