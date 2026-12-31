// Copyright (C) 2026 The Noir Authors

import useFullItem from 'stremio/components/PeekCard/useFullItem';
import { hasText } from 'stremio/common/addonMeta';

// A list often brings the picture of a title and nothing about it, and the window has room for its words.
export const lacksWords = (item: MetaItemPreviewCatalogsWithExtra) => !hasText(item.description);

const DETAILS = { lacks: lacksWords, rest: 150 };

const useTitle = (item: MetaItemPreviewCatalogsWithExtra) => useFullItem(item, DETAILS);

export default useTitle;
