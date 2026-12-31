// Copyright (C) 2026 The Noir Authors

import type { SpokenLine } from 'stremio/common/SubtitleSync';

export type SubtitleChoice = {
    id: string,
    lang: string,
    origin?: string,
    url?: string | null,
    embedded?: boolean,
};

// The app reads the second subtitle and draws it by itself, so it needs a file on the internet. The subtitles inside
// the video are drawn by the player, and an add-on is never given a way to a file of this computer.
const hasFile = (track: SubtitleChoice): boolean => !track.embedded && /^https?:\/\/\S/i.test(track.url ?? '');

// The subtitle of another language that goes beside the main one. One from the same add-on comes first, because its
// timing is more often the same.
export const pickSecond = <Track extends SubtitleChoice>(tracks: Track[], language: string, main: SubtitleChoice | null): Track | null => {
    if (language === '' || main?.lang === language) {
        return null;
    }

    const fitting = tracks.filter((track) => hasFile(track) && track.lang === language);
    return fitting.find((track) => Boolean(track.origin) && track.origin === main?.origin) ?? fitting[0] ?? null;
};

// What the subtitle says at a moment of the video. A delay shows every line later, as it does for the main subtitle.
// The player counts in milliseconds, and the lines of a subtitle are in seconds.
export const shownAt = (lines: SpokenLine[], time: number, delay = 0): string[] => {
    const moment = (time - delay) / 1000;
    return lines
        .filter(({ start, end }) => start <= moment && moment < end)
        .map(({ text }) => text);
};
