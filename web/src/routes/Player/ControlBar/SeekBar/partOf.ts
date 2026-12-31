// Copyright (C) 2026 The Noir Authors

import { type Kind, type Part, partAt } from '../../parts';

const NAMES: Record<Kind, string> = {
    recap: 'PLAYER_PART_RECAP',
    intro: 'PLAYER_PART_INTRO',
    credits: 'PLAYER_PART_CREDITS',
    preview: 'PLAYER_PART_PREVIEW',
};

// The name of the part of the video at `time`, in milliseconds, as the bar marks them, or null.
const partOf = (time: number, parts: Part[] | undefined): string | null => {
    const part = partAt(parts ?? [], time);
    return part && NAMES[part.kind];
};

export default partOf;
