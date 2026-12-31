// Copyright (C) 2026 The Noir Authors

import readSubtitle, { type Subtitle } from './readSubtitle';

// A subtitle that came inside the film, with what the film says about it.
type Inside = Subtitle & {
    // Only the lines in another language.
    forced?: boolean,
    // It also says the sounds, for who cannot hear them.
    hearing?: boolean,
    // The one that the film would show by itself.
    preferred?: boolean,
};

// Some films mark such a subtitle, and others only write it in its name.
const isPart = (track: Inside) => track.forced === true || readSubtitle(track).forced;

// The whole subtitles first, and those without the sounds before the ones for who cannot hear. The film orders the rest.
const orderInside = <Track extends Inside>(tracks: Track[]): Track[] => {
    const keysOf = (track: Track) => [Number(isPart(track)), Number(track.hearing === true || readSubtitle(track).hearing), Number(track.preferred !== true)];
    return tracks
        .map((track, index) => ({ track, keys: keysOf(track).concat(index) }))
        .sort((a, b) => {
            const different = a.keys.findIndex((key, index) => key !== b.keys[index]);
            return a.keys[different] - b.keys[different];
        })
        .map(({ track }) => track);
};

export { isPart };
export default orderInside;
