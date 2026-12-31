// Copyright (C) 2026 The Noir Authors

const readPart = (link: string | null, pattern: RegExp): string | null => {
    const match = link?.match(pattern);
    if (!match) return null;
    try {
        return decodeURIComponent(match[1]);
    } catch {
        return null;
    }
};

const getStreamSegment = (link: string | null): string | null => readPart(link, /(?:#|\/)player\/([^/?#]+)/);

// The add-on that gave the source of a link.
const getStreamAddon = (link: string | null): string | null => readPart(link, /(?:#|\/)player\/[^/?#]+\/([^/?#]+)/);

export { getStreamAddon, getStreamSegment };
