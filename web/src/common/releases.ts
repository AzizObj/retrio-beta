// Copyright (C) 2026 The Noir Authors

// The first that fits wins, so the exact ones come before the general ones. Words that a film can be called have to be
// in capitals ("CAM", "WEB").
const RELEASES: [string, RegExp][] = [
    ['CAM', /\bCAM\b|[ ._](?:HQ[ ._-]?)?TS[ ._-](?=\S)/],
    ['CAM', /\b(?:(?:hd|hq)[ ._-]?cam(?:[ ._-]?rip)?|cam[ ._-]?rip|hd[ ._-]?t[sc]|telesync|telecine|p(?:re)?-?dvd(?:[ ._-]?rip)?)\b/i],
    ['Screener', /\b(?:dvd|bd|web)?[ ._-]?(?:scr|screener)\b/i],
    ['BluRay Remux', /\b(?:bd)?remux\b/i],
    ['BluRay', /\b(?:blu[ ._-]?ray|bd[ ._-]?rip|br[ ._-]?rip|bdmv|bd(?:25|50|66|100))\b/i],
    ['WEB-DL', /\bweb[ ._-]?dl\b/i],
    ['WEBRip', /\bweb[ ._-]?rip\b/i],
    ['HDTV', /\b(?:hd|pd|u?hd)tv(?:[ ._-]?rip)?\b/i],
    ['DVD', /\bdvd(?:[ ._-]?(?:rip|r|5|9))?\b/i],
    ['WEB', /\bWEB\b/],
];

// What a film was made from, in the words people know: "BluRay", "WEB-DL".
export const readRelease = (words: string): string | null => RELEASES.find(([, pattern]) => pattern.test(words))?.[0] ?? null;
