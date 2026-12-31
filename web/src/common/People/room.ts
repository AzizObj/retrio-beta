// Copyright (C) 2026 The Noir Authors

// Everybody who uses this device has a room in the storage of the app: the core and our own settings read and write
// there. The first person keeps the names that the app always had, so nothing of theirs ever has to be moved.
const PEOPLE = 'people';
const ROOM = 'person:';

// What belongs to the device, and is the same for everybody.
const SHARED = ['animeUpscaler', 'downloads-owners', 'mdblist-key', 'mdblist-ratings', 'subtitleDelays', 'subtitleSegments'];
// The owner of a picture is in its name already.
const PICTURES = 'custom-avatar:';

const isShared = (key: string) => SHARED.includes(key) || key.startsWith(PICTURES);

const getSelected = (): string | null => {
    try {
        const { selected, people } = JSON.parse(localStorage.getItem(PEOPLE) ?? '{}');
        return people.some(({ id }: { id: string }) => id === selected) ? selected : null;
    } catch (_e) {
        return null;
    }
};

const getPrefix = (person: string | null) => person === null ? '' : `${ROOM}${person}:`;

const createRoom = (person: string | null) => {
    const prefix = getPrefix(person);
    const toStored = (key: string) => isShared(key) ? key : prefix + key;
    const isHere = (stored: string) => isShared(stored) ||
        (person === null ? stored !== PEOPLE && !stored.startsWith(ROOM) : stored.startsWith(prefix));

    return {
        getItem: (key: string) => localStorage.getItem(toStored(key)),
        setItem: (key: string, value: string) => localStorage.setItem(toStored(key), value),
        removeItem: (key: string) => localStorage.removeItem(toStored(key)),
        keys: () => Object.keys(localStorage).filter(isHere).map((stored) => isShared(stored) ? stored : stored.slice(prefix.length)),
        // Leaves what is shared. The other people still need it.
        clear: () => Object.keys(localStorage).filter((stored) => isHere(stored) && !isShared(stored)).forEach((stored) => localStorage.removeItem(stored)),
    };
};

// Somebody else comes with a new page, so the person never changes while this one is open.
const PERSON = getSelected();
const room = createRoom(PERSON);

export { PEOPLE, PERSON, createRoom, room };
