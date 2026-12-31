// Copyright (C) 2026 The Noir Authors

import { readAddonLink } from '../addonUrl';

// The link of an add-on among whatever the person copied last. Any other link is none of our business.
export const readCopiedLink = (text: string): string | null => {
    // Two links under each other would be read as one, and the key in the second would go to the site of the first.
    const link = /\s/.test(text.trim()) ? null : readAddonLink(text);
    return link !== null && new URL(link).pathname.endsWith('/manifest.json') ? link : null;
};
