// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';

const KEY_PREFIX = 'custom-avatar:';

const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    window.addEventListener('storage', listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', listener);
    };
};

const getCustomAvatar = (owner: string) => room.getItem(KEY_PREFIX + owner);

const removeCustomAvatar = (owner: string) => {
    room.removeItem(KEY_PREFIX + owner);
    listeners.forEach((listener) => listener());
};

// The picture is small already (see PlacePicture). Throws when the device has no room for it, and the old one stays.
const saveCustomAvatar = (owner: string, picture: string) => {
    room.setItem(KEY_PREFIX + owner, picture);
    listeners.forEach((listener) => listener());
};

export { getCustomAvatar, removeCustomAvatar, saveCustomAvatar, subscribe };
