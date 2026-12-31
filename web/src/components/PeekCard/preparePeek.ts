// Copyright (C) 2026 The Noir Authors

import fetchAddonMeta, { fillIn, hasText, knownAddonMeta } from 'stremio/common/addonMeta';

export type Addons = Parameters<typeof fetchAddonMeta>[0];

// The wide pictures that are decoded and ready to paint, so a card shows them from its first frame.
const decoded = new Set<string>();

// Some rows know only the name and poster of a title, as the Continue watching row: the card asks the addons for the rest.
export const lacksDetails = (item: MetaItemPreviewCatalogsWithExtra) => !hasText(item.description) && !hasText(item.background);

export const isDecoded = (url: string | null | undefined) => hasText(url) && decoded.has(url);

// The details that a card needs to open at its full size: the wide picture of the title comes back, to be decoded.
// The addons are asked for only when the row does not know the title and the addons did not answer for it yet.
export const prepareDetails = async (item: MetaItemPreviewCatalogsWithExtra, addons: () => Promise<Addons>, lacks = lacksDetails): Promise<string | null> => {
    if (!lacks(item)) return item.background ?? null;
    const meta = knownAddonMeta(item.type, item.id) ?? await fetchAddonMeta(await addons(), item.type, item.id);
    return fillIn(item, meta).background ?? null;
};

// The wide picture, ready to paint. A picture that cannot be had leaves the poster in its place.
export const decodePicture = async (url: string): Promise<void> => {
    if (decoded.has(url)) return;
    const image = new Image();
    image.src = url;
    try {
        await image.decode();
        decoded.add(url);
    } catch {
        // The card shows the poster in its place.
    }
};
