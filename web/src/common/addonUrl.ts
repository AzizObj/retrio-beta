// Copyright (C) 2026 The Noir Authors

import { getRealUrl } from './Films/engine';

const MANIFEST = '/manifest.json';
const MANIFEST_AT_THE_END = /\/manifest\.json(?=$|\?)/;

// Where an add-on answers what it has for a title. Null when it isn't one on the internet.
const getAddonUrl = (transportUrl: string, resource: string, type: string, id: string): string | null => {
    const url = getRealUrl(transportUrl);
    if (url === null || !/^https?:\/\//.test(url) || !url.endsWith(MANIFEST)) return null;
    const base = url.slice(0, -MANIFEST.length);
    return `${base}/${[resource, type, id].map(encodeURIComponent).join('/')}.json`;
};

// The link of an add-on that a person typed or pasted. Null when there is nothing on the internet at it.
export const readAddonLink = (text: string): string | null => {
    try {
        const { protocol, href } = new URL(text.trim().replace(/^stremio:\/\//i, 'https://'));
        return protocol === 'https:' || protocol === 'http:' ? href : null;
    } catch {
        return null;
    }
};

// The page where the person sets the add-on up.
export const getConfigureUrl = (transportUrl: string) => transportUrl.replace(MANIFEST_AT_THE_END, '/configure');

// Where an add-on comes from, without what the person chose and without the keys in its link.
export const getAddonHost = (transportUrl: string): string | null => {
    try {
        return new URL(transportUrl).host || null;
    } catch {
        return null;
    }
};

// An error may quote the link it failed on.
export const hideLinks = (message: string) =>
    message.replace(/\b(?:https?|stremio):\/\/[^\s"'<>]+/gi, (link) => (getAddonHost(link) ?? '') + (/[).,;:!?]+$/.exec(link)?.[0] ?? ''));

// An add-on keeps what the person chose in its link, and the key of a service too. The link of one that is the same for
// everybody has nothing but its name.
export const isPersonalLink = (transportUrl: string) => {
    try {
        const { pathname, search, hash, username, password } = new URL(transportUrl);
        return pathname !== MANIFEST || [search, hash, username, password].some((part) => part !== '');
    } catch {
        return true;
    }
};

export default getAddonUrl;
