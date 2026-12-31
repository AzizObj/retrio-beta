// Copyright (C) 2026 The Noir Authors

import { useState } from 'react';
import { choose, countNew, nameEpisodes } from 'stremio/common/Moving';
import type { AccountProfile, Chosen, Found, Other } from 'stremio/common/Moving';
import { MAX_PEOPLE, usePeople } from 'stremio/common/People';
import { createPin } from 'stremio/common/People/pin';

// Somebody of the account who can come along.
export type Guest = AccountProfile & {
    // Whose library comes to the person of now.
    isMine: boolean,
    isComing: boolean,
    // As they typed it. The account has shown that it is theirs.
    pin: string | null,
};

export type Coming = { guest: Guest, chosen: Chosen };

// What of a profile the core can read, with the ids of the watched episodes.
export const prepare = async (found: Found, signal: AbortSignal): Promise<Chosen> => {
    const chosen = await choose(found);
    const { titles, lost } = await nameEpisodes(chosen.titles, signal);
    return { ...chosen, titles, lost: { ...chosen.lost, marks: chosen.lost.marks + lost } };
};

export const isClosed = ({ hasPin, pin }: Guest) => hasPin && pin === null;

const toPin = (pin: string | null) => pin === null ? null : createPin(pin);

export const toOther = async ({ guest, chosen }: Coming): Promise<Other> => {
    const { id, name, avatar, gravatarHash, canManageAddons, pin } = guest;
    return { id, name, avatar, gravatarHash, canManageAddons, pin: await toPin(pin), titles: chosen.titles, addons: chosen.addons, lost: chosen.lost };
};

// How the account calls the person of now.
export const toOwn = async ({ name, avatar, gravatarHash, pin }: Guest) => ({ name, avatar, gravatarHash, pin: await toPin(pin) });

// Who of the account comes along. The person of now always does.
const useGuests = () => {
    const { people } = usePeople();
    const [guests, setGuests] = useState<Guest[]>([]);
    // Whose PIN is asked for.
    const [asked, setAsked] = useState<Guest | null>(null);

    const change = (id: string, changes: Partial<Guest>) => setGuests((guests) => guests.map((guest) => guest.id === id ? { ...guest, ...changes } : guest));

    const press = (guest: Guest) => {
        if (isClosed(guest)) setAsked(guest);
        else if (!guest.isMine) change(guest.id, { isComing: !guest.isComing });
    };

    // The account took the PIN.
    const open = ({ id }: Guest, pin: string) => {
        change(id, { pin, isComing: true });
        setAsked(null);
    };

    const coming = guests.filter(({ isMine, isComing }) => isComing && !isMine);
    const hasRoom = people.length + countNew(coming.map(({ id }) => id)) <= MAX_PEOPLE;

    return { guests, asked, coming, hasRoom, setGuests, setAsked, press, open };
};

export default useGuests;
