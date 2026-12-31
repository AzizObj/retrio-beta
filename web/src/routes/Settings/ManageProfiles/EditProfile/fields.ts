// Copyright (C) 2026 The Noir Authors

import { getGravatarHashFromUrl } from 'stremio/common/gravatar';

export type Fields = {
    name: string,
    // The number of the cassette in the account.
    avatar: number | null,
    gravatarHash: string | null,
    canManageAddons: boolean,
    // Only a new profile has these two in the form. The PIN of another one is changed at once, and by itself.
    cloneAddons: boolean,
    pin: string,
};

export type Changes = Partial<Pick<Fields, 'name' | 'avatar' | 'canManageAddons'>> & { gravatarHash?: string };

const EMPTY: Fields = { name: '', avatar: null, gravatarHash: null, canManageAddons: true, cloneAddons: true, pin: '' };

const readFields = (profile?: UserProfile): Fields => profile === undefined ? EMPTY : {
    ...EMPTY,
    name: profile.name,
    avatar: profile.avatar ?? null,
    gravatarHash: getGravatarHashFromUrl(profile.gravatar),
    canManageAddons: profile.canManageAddons ?? true,
};

// What the account does not have yet. Nobody loses a name: an empty one is not kept.
const findChanges = (profile: UserProfile, fields: Fields): Changes | null => {
    const now = readFields(profile);
    const changes: Changes = {};
    const name = fields.name.trim();

    if (fields.name !== now.name && name !== '' && name !== now.name) changes.name = name;
    if (fields.avatar !== null && fields.avatar !== now.avatar) changes.avatar = fields.avatar;
    if (fields.gravatarHash !== now.gravatarHash) changes.gravatarHash = fields.gravatarHash ?? '';
    if (fields.canManageAddons !== now.canManageAddons) changes.canManageAddons = fields.canManageAddons;

    return Object.keys(changes).length > 0 ? changes : null;
};

export { findChanges, readFields };
