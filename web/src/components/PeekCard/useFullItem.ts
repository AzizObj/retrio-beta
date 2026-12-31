// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useState } from 'react';
// Straight from its file: stremio/common reaches back to the components.
import useProfile from 'stremio/common/useProfile';
import fetchAddonMeta, { fillIn, knownAddonMeta, type AddonMeta } from 'stremio/common/addonMeta';
import { lacksDetails } from './preparePeek';

type Options = {
    lacks?: (item: MetaItemPreviewCatalogsWithExtra) => boolean,
    // How long the title has to stay before the addons are asked, for a person who goes along many of them.
    rest?: number,
};

// The title with what the addons say of it, when its row knows only its name and poster. What came before the card
// opened is there from its first frame.
const useFullItem = (item: MetaItemPreviewCatalogsWithExtra, { lacks = lacksDetails, rest = 0 }: Options = {}): MetaItemPreviewCatalogsWithExtra => {
    const profile = useProfile();
    const lacking = lacks(item);
    const known = lacking ? knownAddonMeta(item.type, item.id) : null;
    const [fetched, setFetched] = useState<{ key: string, meta: AddonMeta | null } | null>(null);
    // A film and a series can have the same id.
    const key = `${item.type}/${item.id}`;
    const meta = known ?? (fetched !== null && fetched.key === key ? fetched.meta : null);

    useEffect(() => {
        if (!lacking || known !== null) return;
        let current = true;
        const ask = () => fetchAddonMeta(profile.addons ?? [], item.type, item.id).then((meta) => {
            if (current) setFetched({ key, meta });
        });
        const timer = rest > 0 ? setTimeout(ask, rest) : null;
        if (timer === null) ask();
        return () => {
            current = false;
            if (timer !== null) clearTimeout(timer);
        };
    }, [lacking, known, profile.addons, item.type, item.id, key, rest]);

    return useMemo(() => lacking ? fillIn(item, meta) : item, [lacking, item, meta]);
};

export default useFullItem;
