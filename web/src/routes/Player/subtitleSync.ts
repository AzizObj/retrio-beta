// Copyright (C) 2017-2026 Smart code 203358507

import { shortName } from 'stremio/common/SubtitleSync';

// A video on a drive of this computer.
const isLocalFile = (address: string | null) => /^(?:file:\/\/\/)?[a-z]:[\\/]/i.test(address ?? '');

// The desktop app can read any part of these.
export const isReadable = (address: string | null) => isLocalFile(address) || /^https?:/.test(address ?? '');

// What one video file is called, for what is saved about its subtitles.
export const getFile = (videoParams: unknown, stream?: Pick<Stream, 'infoHash' | 'fileIdx' | 'url' | 'behaviorHints'>) => {
    const { hash, size } = (videoParams ?? {}) as { hash?: string | null, size?: number | null };
    if (hash && size) return `${hash}:${size}`;
    // One torrent can hold a whole season.
    if (stream?.infoHash) return `${stream.infoHash}:${stream.fileIdx ?? stream.behaviorHints?.filename ?? ''}`;
    // The address can have the key of a paid service in it, and the name is kept in files.
    return stream?.url ? shortName(stream.url) : null;
};
