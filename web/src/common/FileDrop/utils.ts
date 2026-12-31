// Copyright (C) 2026 The Noir Authors

export type FileType = 'application/x-subrip' | 'text/vtt' | 'text/x-ssa' | 'application/x-bittorrent';

// No subtitle and no torrent file is larger, and a film would fill the memory.
export const LARGEST_FILE = 16 * 1024 * 1024;

const NAMES: Record<string, FileType> = {
    srt: 'application/x-subrip',
    vtt: 'text/vtt',
    ass: 'text/x-ssa',
    ssa: 'text/x-ssa',
    torrent: 'application/x-bittorrent',
};

const STARTS: [RegExp, FileType][] = [
    [/^\s*\d+\s*?\n\s*\d+:\d+:\d+[,.]\d+\s*-->/, 'application/x-subrip'],
    [/^\s*WEBVTT/, 'text/vtt'],
    [/^\s*\[Script Info\]/i, 'text/x-ssa'],
    [/^d\d+:/, 'application/x-bittorrent'],
];

// By its name, and without a known one by how it starts. What Windows says of a file is often wrong, or nothing.
export const readFileType = (name: string, buffer: ArrayBuffer): FileType | null => {
    const byName = NAMES[/\.([a-z]+)$/i.exec(name)?.[1].toLowerCase() ?? ''];
    if (byName !== undefined) return byName;
    // The mark that some programs put before a text is no part of it.
    const start = new TextDecoder().decode(buffer.slice(0, 200));
    return STARTS.find(([pattern]) => pattern.test(start))?.[1] ?? null;
};
