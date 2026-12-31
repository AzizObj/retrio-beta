// Copyright (C) 2026 The Noir Authors

import isRule from '../Streams/isRule';
import readText from '../Streams/readText';

const EDGES = /^[\s·•|]+|[\s·•|]+$/g;
// Nothing but the number of the episode, which the page already shows.
const EPISODE = /^[^\p{L}\p{N}]*s[se]?\d+(?:[^\p{L}\p{N}]*e{1,2}\d+)*[^\p{L}\p{N}]*$/iu;
const SIZE = /\d\s*[kmgt]i?b\b/i;
// A longer line needs the whole width.
const SIDE_LENGTH = 24;

// The words of the addon stay as they are. They only take less space: the line with the size goes to the side.
const readDescription = (description: string | null | undefined) => {
    const lines = (description ?? '').split('\n')
        .filter((line) => !isRule(line) && !EPISODE.test(readText(line)))
        .map((line) => line.replace(EDGES, ''))
        .filter((line) => line.length > 0);
    const side = lines.find((line) => line.length <= SIDE_LENGTH && SIZE.test(readText(line))) ?? null;

    return {
        detail: lines.filter((line) => line !== side).join(' · '),
        side,
    };
};

export default readDescription;
