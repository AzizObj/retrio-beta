// Copyright (C) 2017-2025 Smart code 203358507

import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCore } from 'stremio/core';
import { getGravatarUrl } from './gravatar';
import { MAX_PEOPLE, PERSON, addPerson, changePerson, goTo, isRightPin, removePerson, usePeople, type Person } from './People';
import { askTrakt } from './Trakt';
import { refreshDownloads } from './Downloads/engine';
import { noteOwner } from './Downloads/owners';
import useModelState from './useModelState';

export type ImportSource =
    | { type: 'Login', email: string, password: string, facebook?: boolean }
    | { type: 'Apple', token: string, sub: string, email: string, name: string };

export type ImportTarget =
    | { type: 'New', name: string, pin: string | null, avatar: number | null, gravatar_hash: string | null, can_manage_addons: boolean }
    | { type: 'Existing', profile_id: string };

export type NewProfile = {
    name: string,
    pin: string,
    avatar: number | null,
    gravatarHash: string | null,
    canManageAddons: boolean,
    cloneAddons: boolean,
};

// 'waiting': the profile opens by itself, or the core tells why not.
type Switched = 'here' | 'refused' | 'waiting';

const GUEST = 'guest';

const toProfile = ({ id, name, avatar, gravatarHash, canManageAddons, pin }: Person): UserProfile => ({
    _id: id,
    name,
    avatar: avatar ?? undefined,
    gravatar: getGravatarUrl(gravatarHash) ?? undefined,
    hasPin: pin !== null,
    isMaster: false,
    selected: id === PERSON,
    canManageAddons,
    locked: false,
});

// Everybody who uses the app here: the first person, with the profiles of their account when it has some, and then the
// people that live on this device alone.
export const useProfiles = () => {
    const { t } = useTranslation();
    const { transport } = useCore();
    const { people, own, first } = usePeople();
    const ctx = useModelState({ model: 'ctx', action: null }) as Ctx;

    const { auth } = ctx.profile;
    const ofAccount = PERSON === null ? ctx.userProfiles ?? [] : first.byAccount ? first.profiles : [];
    const firstId = PERSON === null && ofAccount.length === 0 ? auth?.user._id ?? GUEST : null;

    const firstProfiles = useMemo((): UserProfile[] => {
        if (PERSON !== null) return first.profiles.map((profile) => ({ ...profile, selected: false }));
        if (firstId === null) return ofAccount;

        const name = own.name ?? auth?.user.email?.split('@')[0] ?? t('SETTINGS_ACCOUNT_GUEST');
        const { avatar = null, gravatarHash = null, pin = null } = own;
        return [{ ...toProfile({ id: firstId, name, avatar, gravatarHash, canManageAddons: true, pin }), isMaster: true, selected: true }];
    }, [first, firstId, ofAccount, own, auth, t]);

    const userProfiles = useMemo(() => [...firstProfiles, ...people.map(toProfile)], [firstProfiles, people]);

    const currentProfile = useMemo(() => {
        return userProfiles?.find((profile: UserProfile) => profile.selected);
    }, [userProfiles]);

    // The first person looks after the others. A profile of the account that belongs to somebody else does not.
    const canManageProfiles = PERSON === null && !auth?.user.parent_id;
    const atLimit = people.length >= MAX_PEOPLE;
    const maxAccountProfiles = auth?.user?.features?.profiles ?? (ctx.profile.hasPremium ? 6 : 1);

    const isOfAccount = useCallback((id: string) => ofAccount.some(({ _id }) => _id === id), [ofAccount]);

    const updateProfile = useCallback((profileId: string, canManageAddons?: boolean, name?: string, pin?: string, avatar?: number, gravatarHash?: string) => {
        if (!isOfAccount(profileId)) {
            const changes = { canManageAddons, name, pin, avatar, gravatarHash: gravatarHash === '' ? null : gravatarHash };
            const given = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
            return changePerson(profileId === firstId ? null : profileId, given);
        }

        return transport.dispatch({
            action: 'ProfilesManager',
            args: {
                action: 'UpdateProfile',
                args: {
                    profile_id: profileId,
                    name: name,
                    pin: pin,
                    can_manage_addons: canManageAddons,
                    avatar: avatar,
                    gravatar_hash: gravatarHash,
                },
            },
        });
    }, [transport, isOfAccount, firstId]);

    const deleteProfile = useCallback(async (profileId: string) => {
        askTrakt(profileId, '/leave');
        if (!isOfAccount(profileId)) {
            removePerson(profileId);
            noteOwner({ owner: profileId, to: null });
            refreshDownloads();
            return;
        }

        return transport.dispatch({
            action: 'ProfilesManager',
            args: {
                action: 'DeleteProfile',
                args: {
                    profile_id: profileId,
                },
            },
        });
    }, [transport, isOfAccount]);

    const importAccount = useCallback((source: ImportSource, target: ImportTarget) => {
        return transport.dispatch({
            action: 'ProfilesManager',
            args: {
                action: 'ImportAccount',
                args: {
                    source,
                    target,
                },
            },
        });
    }, [transport]);

    // The account knows the PINs of its profiles, and only the room of the first person can ask it.
    const asksPinHere = useCallback(({ _id, hasPin }: UserProfile) => hasPin && !(PERSON !== null && isOfAccount(_id)), [isOfAccount]);

    const switchProfile = useCallback(async (profile: UserProfile, pin?: string): Promise<Switched> => {
        const { _id: id, isMaster } = profile;
        if (!isOfAccount(id)) {
            const person = people.find((person) => person.id === id);
            if (!await isRightPin(person !== undefined ? person.pin : own.pin, pin ?? '')) return 'refused';
            if (profile.selected) return 'here';

            goTo(person?.id ?? null, { opened: true });
            return 'waiting';
        }

        if (PERSON !== null) {
            goTo(null, { wanted: id });
            return 'waiting';
        }

        await transport.dispatch({
            action: 'Ctx',
            args: {
                action: 'SwitchProfile',
                args: {
                    profile_id: pin === undefined && isMaster ? undefined : id,
                    pin: pin,
                },
            },
        });
        return 'waiting';
    }, [transport, people, own.pin, isOfAccount]);

    const installAddonForProfile = useCallback((profileId: string, addon: Addon) => {
        return transport.dispatch({
            action: 'ProfilesManager',
            args: {
                action: 'InstallAddonForProfile',
                args: {
                    profile_id: profileId,
                    addon: addon,
                },
            },
        });
    }, [transport]);

    const uninstallAddonForProfile = useCallback((profileId: string, addon: Addon) => {
        return transport.dispatch({
            action: 'ProfilesManager',
            args: {
                action: 'UninstallAddonForProfile',
                args: {
                    profile_id: profileId,
                    addon: addon,
                },
            },
        });
    }, [transport]);

    return {
        userProfiles,
        firstProfiles,
        accountProfiles: ofAccount,
        maxAccountProfiles,
        currentProfile,
        canManageProfiles,
        atLimit,
        isOfAccount,
        asksPinHere,
        createProfile: addPerson,
        updateProfile,
        deleteProfile,
        importAccount,
        switchProfile,
        installAddonForProfile,
        uninstallAddonForProfile,
    };
};
