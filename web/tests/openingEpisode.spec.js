// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const { getOpeningEpisode } = loadSource('src/routes/Details/getEpisodeToPlay.ts');

const episode = (season, number, more = {}) => ({ id: `tt1:${season}:${number}`, season, episode: number, watched: false, upcoming: false, ...more });

describe('the episode a series opens on', () => {
    const videos = [episode(1, 1), episode(1, 2), episode(2, 1), episode(0, 1)];

    it('is the first episode of a series not started', () => {
        expect(getOpeningEpisode(videos, null, {}).id).toBe('tt1:1:1');
        expect(getOpeningEpisode(videos, undefined, {}).id).toBe('tt1:1:1');
    });

    it('is the episode the series is on, or the next one when that one is finished', () => {
        expect(getOpeningEpisode(videos, 'tt1:1:2', {}).id).toBe('tt1:1:2');
        const seen = videos.map((video) => video.id === 'tt1:1:2' ? { ...video, watched: true } : video);
        expect(getOpeningEpisode(seen, 'tt1:1:2', {}).id).toBe('tt1:2:1');
    });

    it('is the first episode of a series all watched, not a special', () => {
        const seen = videos.map((video) => ({ ...video, watched: true }));
        expect(getOpeningEpisode(seen, 'tt1:2:1', {}).id).toBe('tt1:1:1');
    });

    it('is not an episode still to come', () => {
        const waiting = [episode(1, 1, { watched: true }), episode(1, 2, { upcoming: true })];
        expect(getOpeningEpisode(waiting, 'tt1:1:1', {}).id).toBe('tt1:1:1');
        expect(getOpeningEpisode([episode(1, 1, { upcoming: true })], null, {})).toBeNull();
    });

    it('is none for videos that are not episodes', () => {
        expect(getOpeningEpisode([{ id: 'yt:1', watched: false, upcoming: false }], null, {})).toBeNull();
        expect(getOpeningEpisode([episode(0, 1)], null, {})).toBeNull();
        expect(getOpeningEpisode([], null, {})).toBeNull();
    });
});
