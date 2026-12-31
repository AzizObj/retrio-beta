// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';
import shortName from './shortName';

// The newest one comes first. The address of an add-on or of a source can have the key of a paid service in it, so a
// video and its subtitle are kept under a short name.
type Named<T> = T & { name: string };

const MAX_SAVED = 100;

const nameOf = (file: string, track: string) => shortName(`${file}\n${track}`);

const parse = (raw: string | null): Record<string, unknown>[] => {
    try {
        const saved: unknown = JSON.parse(raw ?? '[]');
        if (!Array.isArray(saved)) return [];
        // The first versions kept the file and the track as they are.
        return saved
            .filter((item) => item)
            .map(({ file, track, ...item }) => typeof file === 'string' && typeof track === 'string' ? { ...item, name: nameOf(file, track) } : item);
    } catch (_e) {
        return [];
    }
};

export const withoutAddresses = (raw: string): string => JSON.stringify(parse(raw));

const createList = <T extends object>(key: string, isValid: (item: T) => boolean) => {
    // The player asks on every render; the list is read again only when it changed.
    let cache: { raw: string | null, all: Named<T>[] } = { raw: null, all: [] };

    const readAll = () => {
        let raw: string | null;
        try {
            raw = room.getItem(key);
        } catch (_e) {
            return [];
        }
        if (raw !== cache.raw) cache = { raw, all: (parse(raw) as Named<T>[]).filter(isValid) };
        return cache.all;
    };

    const find = (file: string, track: string): T | undefined => {
        const name = nameOf(file, track);
        return readAll().find((item) => item.name === name);
    };

    // Null when there is nothing to keep any more.
    const put = (file: string, track: string, item: T | null) => {
        const name = nameOf(file, track);
        const others = readAll().filter((other) => other.name !== name);
        const all = item === null ? others : [{ ...item, name }, ...others];
        try {
            room.setItem(key, JSON.stringify(all.slice(0, MAX_SAVED)));
        } catch (error) {
            console.error('SubtitleSync', `Failed to save the ${key}`, error);
        }
    };

    return { find, put };
};

export default createList;
