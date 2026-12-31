// Copyright (C) 2026 The Noir Authors

import convertStream from '@stremio/stremio-video/src/withStreamingServer/convertStream';

type Place = {
    time: number | null,
    duration: number | null,
    // The film is here up to this time.
    buffered: number | null,
};

type Episode = {
    season?: number,
    episode?: number,
};

const SOON = 60 * 1000;
// The player never says that it has a film to its very last moment.
const ALMOST_ALL = 3 * 1000;

// The next episode gets ready when nothing of this one is left to load, so that it takes the line from nobody.
const isTimeForNext = ({ time, duration, buffered }: Place, isShown: boolean) =>
    time !== null && duration !== null && buffered !== null && buffered >= duration - ALMOST_ALL && (isShown || duration - time <= SOON);

const getAddress = async (stream: Stream, { season, episode }: Episode, serverUrl: string | null): Promise<string | null> => {
    // The engine asks for these with the headers of the add-on, each time anew.
    if (stream.behaviorHints?.proxyHeaders || typeof stream.url !== 'string' && serverUrl === null) return null;
    const { url } = await convertStream(serverUrl, stream, { season, episode });
    return url;
};

export { isTimeForNext, getAddress, type Place, type Episode };
