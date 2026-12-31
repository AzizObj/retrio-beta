// Copyright (C) 2026 The Noir Authors

// What the films and series of this session are called. The player opens before it has read about the film, and all that
// it knows then is the text of the source, such as "4K" and a flag. That text never takes the place of the name.
const names = new Map<string, string>();

export const rememberName = (id?: string | null, name?: string | null) => {
    if (id && name?.trim()) names.set(id, name.trim());
};

export const getKnownName = (id?: string | null) => id && names.get(id) || null;

type Art = { background: string | null, logo: string | null };

// The pictures of the page that the film was opened from. With them the player begins where that page ended, and not in the dark.
const art = new Map<string, Art>();

export const rememberArt = (id?: string | null, background?: string | null, logo?: string | null) => {
    if (id) art.set(id, { background: background || null, logo: logo || null });
};

export const getKnownArt = (id?: string | null): Art | null => id && art.get(id) || null;

type Episode = Pick<Video, 'title' | 'season' | 'episode'>;

// The episode that was chosen on that page, so its line does not go and come back on the way to the player.
const episodes = new Map<string, Episode>();

export const rememberEpisode = (videoId?: string | null, episode?: Episode | null) => {
    if (videoId && episode) episodes.set(videoId, episode);
};

export const getKnownEpisode = (videoId?: string | null): Episode | null => videoId && episodes.get(videoId) || null;
