// Copyright (C) 2017-2026 Smart code 203358507

import { useMemo } from 'react';
import CONSTANTS from 'stremio/common/CONSTANTS';

export type MetaLink = {
    label: string,
    href?: string,
    // A link that leaves the app opens next to it and not in its place.
    target?: string,
};

export type MetaLinkGroup = {
    category: string,
    links: MetaLink[],
};

type MetaLinks = {
    groups: MetaLinkGroup[],
    imdb: MetaLink | null,
    share: MetaLink | null,
};

const ALLOWED_REDIRECTS: RegExp[] = [
    /^\/search$/,
    /^\/discover(?:\/[^/]*\/[^/]*\/[^/]*)?$/,
    /^\/(?:metadetails|detail)\/[^/]*\/[^/]*(?:\/[^/]*)?$/,
];

// Some names come from a web page and still have its marks for a few signs: "Conan O&apos;Brien".
const SIGNS: Record<string, string> = { '&apos;': '\'', '&#39;': '\'', '&quot;': '"', '&amp;': '&' };
const readName = (name: string) => name.replace(/&(?:apos|#39|quot|amp);/g, (sign) => SIGNS[sign]);

const parseUrl = (value: string): URL | null => {
    try {
        return new URL(value);
    } catch {
        return null;
    }
};

const IMDB = /^(?:www\.)?imdb\.com$/;

// The score of a title, with the page that it comes from.
export const isScore = ({ category, url }: Link): boolean => category === CONSTANTS.IMDB_LINK_CATEGORY && IMDB.test(parseUrl(url)?.hostname ?? '');

const useMetaLinks = (links: Link[] | null | undefined): MetaLinks => {
    return useMemo(() => {
        const groups = new Map<string, MetaLink[]>();
        let imdb: MetaLink | null = null;
        let share: MetaLink | null = null;

        const push = (category: string, link: MetaLink) => {
            const group = groups.get(category) ?? [];
            group.push(link);
            groups.set(category, group);
        };

        (links ?? []).forEach((link) => {
            if (!link || typeof link.category !== 'string' || typeof link.url !== 'string') {
                return;
            }

            const url = parseUrl(link.url);
            if (url === null) {
                return;
            }

            if (link.category === CONSTANTS.IMDB_LINK_CATEGORY) {
                if (isScore(link)) {
                    imdb = { label: link.name, href: link.url };
                }
            } else if (link.category === CONSTANTS.SHARE_LINK_CATEGORY) {
                share = { label: link.name, href: link.url };
            } else if (url.protocol === CONSTANTS.PROTOCOL) {
                if (ALLOWED_REDIRECTS.some((regexp) => regexp.test(url.pathname))) {
                    push(link.category, { label: readName(link.name), href: `#${url.pathname}${url.search}` });
                }
            } else if (url.hostname.length > 0) {
                push(link.category, { label: readName(link.name), href: link.url, target: '_blank' });
            }
        });

        return {
            groups: Array.from(groups, ([category, links]) => ({ category, links }))
                .filter(({ category }) => category !== CONSTANTS.WRITERS_LINK_CATEGORY),
            imdb,
            share,
        };
    }, [links]);
};

export default useMetaLinks;
