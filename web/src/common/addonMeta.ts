// Copyright (C) 2026 The Noir Authors

// The details of one title straight from the addons, for the places where the core gives only its name and poster.

import getAddonUrl from './addonUrl';
import CONSTANTS from './CONSTANTS';
import { FILMS_URL, getLastAddress } from './Films/engine';
import { isScore } from './useMetaLinks';

export type AddonMeta = Partial<Pick<MetaItemPreview, 'description' | 'logo' | 'background' | 'releaseInfo' | 'runtime' | 'links'>> & {
    released?: string,
};

type Resource = {
    name: string,
    types?: string[],
    idPrefixes?: string[],
};

export type ServingAddon = {
    transportUrl: string,
    manifest: {
        types?: string[],
        idPrefixes?: string[],
        resources?: (string | Resource)[],
    },
};

const TIMEOUT = 8000;
const cache = new Map<string, Promise<AddonMeta | null>>();
// The answers that came, for a card that opens with them at once.
const answers = new Map<string, AddonMeta>();

const matchesId = (prefixes: string[] | undefined, id: string) => {
    return !Array.isArray(prefixes) || prefixes.some((prefix) => id.startsWith(prefix));
};

// An addon gives something for this title when it has the resource for its type and for ids like its own.
export const serves = ({ manifest }: ServingAddon, name: string, type: string, id: string): boolean => {
    return (manifest.resources ?? []).some((resource) => {
        if (resource === name) {
            return (manifest.types ?? []).includes(type) && matchesId(manifest.idPrefixes, id);
        }

        return typeof resource === 'object' && resource !== null && resource.name === name &&
            (resource.types ?? manifest.types ?? []).includes(type) &&
            matchesId(resource.idPrefixes ?? manifest.idPrefixes, id);
    });
};

const text = (value: unknown) => typeof value === 'string' && value.length > 0 ? value : undefined;

export const hasText = (value: string | null | undefined): value is string => typeof value === 'string' && value.length > 0;

// A list can come with the genres of a title and without its score.
const fillLinks = (own: Link[], known: Link[]) => own.length === 0 ? known : own.some(isScore) ? own : own.concat(known.filter(isScore));

// What the item lacks, from the addon. What the item has stays.
export const fillIn = (item: MetaItemPreviewCatalogsWithExtra, meta: AddonMeta | null): MetaItemPreviewCatalogsWithExtra => {
    if (meta === null) return item;

    return {
        ...item,
        description: hasText(item.description) ? item.description : meta.description ?? null,
        logo: hasText(item.logo) ? item.logo : meta.logo ?? null,
        background: hasText(item.background) ? item.background : meta.background ?? null,
        releaseInfo: hasText(item.releaseInfo) ? item.releaseInfo : meta.releaseInfo ?? null,
        runtime: hasText(item.runtime) ? item.runtime : meta.runtime ?? null,
        released: item.released ?? (hasText(meta.released) ? new Date(meta.released) : null),
        links: fillLinks(item.links, meta.links ?? []),
    };
};

// Each leads to our own films of that kind, as the core writes it.
const toGenreLinks = (genres: unknown, type: unknown): Link[] => (Array.isArray(genres) ? genres : [])
    .filter((genre): genre is string => hasText(genre))
    .map((genre) => ({
        name: genre,
        category: CONSTANTS.GENRES_LINK_CATEGORY,
        url: `stremio:///discover/${encodeURIComponent(FILMS_URL)}/${encodeURIComponent(String(type))}/top?genre=${encodeURIComponent(genre)}`,
    }));

const isGenre = ({ category }: Link) => category.toLowerCase().startsWith('genre');

// Only what the card shows, and only in the shape it expects.
export const readMeta = (body: unknown): AddonMeta | null => {
    const meta = (body as { meta?: Record<string, unknown> } | null)?.meta;
    if (typeof meta !== 'object' || meta === null) return null;

    const told = (Array.isArray(meta.links) ? meta.links : []).filter((link): link is Link => {
        return typeof link?.name === 'string' && typeof link?.category === 'string' && typeof link?.url === 'string';
    });
    // Some addons have the genres only in their own field.
    const links = told.some(isGenre) ? told : told.concat(toGenreLinks(meta.genres, meta.type));

    return {
        description: text(meta.description),
        logo: text(meta.logo),
        background: text(meta.background),
        releaseInfo: text(meta.releaseInfo),
        runtime: text(meta.runtime),
        released: text(meta.released),
        links: links.length > 0 ? links : undefined,
    };
};

const request = async (addons: ServingAddon[], type: string, id: string): Promise<AddonMeta | null> => {
    for (const addon of addons) {
        const url = serves(addon, 'meta', type, id) ? getAddonUrl(addon.transportUrl, 'meta', type, id) : null;
        if (url === null) continue;
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
            const meta = response.ok ? readMeta(await response.json()) : null;
            if (meta !== null) return meta;
        } catch {
            // The next addon may have it.
        }
    }

    return null;
};

// Our own films answer in the language of the app, which can change.
const toKey = (type: string, id: string) => `${getLastAddress()}/${type}/${id}`;

// Asked once a session for each title; a failed answer is asked again the next time.
const fetchAddonMeta = (addons: ServingAddon[], type: string, id: string): Promise<AddonMeta | null> => {
    const key = toKey(type, id);
    const known = cache.get(key);
    if (known !== undefined) return known;

    const pending = request(addons, type, id).then((meta) => {
        if (meta === null) cache.delete(key);
        else answers.set(key, meta);
        return meta;
    });
    cache.set(key, pending);
    return pending;
};

// What the addons already answered for this title in this session, without asking them.
export const knownAddonMeta = (type: string, id: string): AddonMeta | null => answers.get(toKey(type, id)) ?? null;

export default fetchAddonMeta;
