// Copyright (C) 2026 The Noir Authors

import { withoutOldPicture } from 'stremio/common/Films/oldPictures';

// What the core tells of a title in the library and in what is being watched.
export type LibCard = Pick<LibraryItem, '_id' | 'name' | 'type' | 'poster' | 'posterShape' | 'behaviorHints'> & {
    progress: number,
    state: { videoId: string | null },
    deepLinks: LibraryItemDeepLinks,
    watched?: boolean,
};

// A library item knows only its name and poster. This is the title it stands for, with room for what the addons say of it.
const toPreview = (item: Omit<LibCard, 'progress' | 'state'>): MetaItemPreviewCatalogsWithExtra => ({
    id: item._id,
    type: item.type,
    name: item.name,
    poster: withoutOldPicture(item.poster),
    posterShape: item.posterShape,
    description: null,
    background: null,
    logo: null,
    releaseInfo: null,
    runtime: null,
    released: null,
    trailerStreams: [],
    links: [],
    behaviorHints: item.behaviorHints,
    inLibrary: true,
    watched: Boolean(item.watched),
    deepLinks: item.deepLinks,
});

export default toPreview;
