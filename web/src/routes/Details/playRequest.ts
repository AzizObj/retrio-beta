// Copyright (C) 2026 The Noir Authors

import type { PrimaryAction } from './Actions';

type PlayRequestDecision = 'ignore' | 'waiting' | 'give-up' | 'ready';

// A Continue watching card asks the page to play: the saved place with a new link of its source, or the best source.
// A link to another app or website is left for the person to press.
const getPlayRequestDecision = (requested: boolean, videoId: string | undefined, action: PrimaryAction | null, loading: boolean, streamId: string | null | undefined = videoId): PlayRequestDecision => {
    if (!requested || !videoId) return 'ignore';
    if (videoId !== streamId) return 'waiting';
    if (action?.disabled || loading) return 'waiting';
    if (!action || !action.href) return 'give-up';
    if (action.target === '_blank' || !(action.href.startsWith('#/') || action.href.startsWith('/'))) return 'give-up';
    return 'ready';
};

export { getPlayRequestDecision };
