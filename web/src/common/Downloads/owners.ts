// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';

// The engine knows whose films they are, and it may not run yet when that changes: a library moves to this device, or
// somebody is deleted. So it is noted, and told before the next list is asked for.
const OWNERS = 'downloads-owners';

// Without somebody to give them to, the films are deleted.
type Change = { owner: string, to: string | null };

const isChange = (value: unknown): value is Change => typeof value === 'object' && value !== null && typeof (value as Change).owner === 'string';

const read = (text: string | null): Change[] => {
    try {
        const changes: unknown = JSON.parse(text ?? '[]');
        return Array.isArray(changes) ? changes.filter(isChange) : [];
    } catch (_e) {
        return [];
    }
};

const withOwner = (text: string | null, change: Change) => JSON.stringify([...read(text), change]);

const noteOwner = (change: Change) => room.setItem(OWNERS, withOwner(room.getItem(OWNERS), change));

const hasNews = () => room.getItem(OWNERS) !== null;

type Send = (action: string, body: object) => Promise<unknown>;

const tellAll = async (send: Send) => {
    for (let changes = read(room.getItem(OWNERS)); changes.length > 0; changes = read(room.getItem(OWNERS))) {
        const [{ owner, to }] = changes;
        await send('give', { owner, to: to ?? '' });
        // Something more may be noted by now.
        const others = read(room.getItem(OWNERS)).slice(1);
        if (others.length > 0) room.setItem(OWNERS, JSON.stringify(others));
        else room.removeItem(OWNERS);
    }
};

// Two at once would each take a note away, and one of them was never told.
let telling: Promise<void> | null = null;
const tellOwners = (send: Send): Promise<void> => telling ??= tellAll(send).finally(() => {
    telling = null;
});

export { OWNERS, hasNews, noteOwner, tellOwners, withOwner };
