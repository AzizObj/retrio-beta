// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { saveCustomAvatar } from 'stremio/common/CustomAvatar';
import { getGravatarUrl } from 'stremio/common/gravatar';
import useToast from 'stremio/common/Toast/useToast';
import { useAvatar } from 'stremio/common/useAvatar';
import { useProfiles } from 'stremio/common/useProfiles';
import useProfilesManager from 'stremio/common/useProfilesManager';
import { Page } from '../../components';
import Customize from '../Customize';
import { readFields, type Fields } from './fields';
import Form from './Form';
import More from './More';
import useAutoSave from './useAutoSave';
import useCreate from './useCreate';
import useOwnPicture from './useOwnPicture';
import styles from './EditProfile.less';

type Props = {
    profileId: string,
    section?: string,
};

const NEW = 'add';
const LIST = '/settings/manage-profiles';

// One profile: its page, and the two pages behind it. What was written stays while the person goes between them.
const EditProfile = ({ profileId, section }: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const toast = useToast();
    const { userProfiles, atLimit, isOfAccount, updateProfile, deleteProfile } = useProfiles();
    const manager = useProfilesManager(profileId);
    const isNew = profileId === NEW;
    const loaded = manager?.profileData?.profile;
    const profile: UserProfile | undefined = isNew ? undefined : loaded?._id === profileId ? loaded : userProfiles?.find(({ _id }: UserProfile) => _id === profileId);

    const [edits, setEdits] = useState<Partial<Fields>>({});
    const fields = useMemo(() => ({ ...readFields(profile), ...edits }), [profile, edits]);
    const onChange = useCallback((changes: Partial<Fields>) => setEdits((edits) => ({ ...edits, ...changes })), []);
    const dropChanges = useAutoSave(profile, fields);

    const own = useOwnPicture(profile?._id);
    const { cassette, picture } = useAvatar({ profileAvatar: fields.avatar ?? undefined, profileGravatar: getGravatarUrl(fields.gravatarHash) });

    // Back to where the person came from. A link from elsewhere has no page of ours behind it.
    const goBack = useCallback((to: string) => {
        location.state?.inside ? navigate(-1) : navigate(to, { replace: true });
    }, [location.state, navigate]);
    const onLeave = useCallback(() => goBack(LIST), [goBack]);
    const onOpen = useCallback((section: string) => navigate(`${LIST}/${profileId}/${section}`, { state: { inside: true } }), [navigate, profileId]);

    const onCreated = useCallback((id: string) => {
        if (own.picture !== null) {
            try {
                saveCustomAvatar(id, own.picture);
            } catch (error) {
                console.error('EditProfile', error);
                toast.show({ type: 'error', title: t('PLACE_NO_ROOM'), timeout: 6000 });
            }
        }
        onLeave();
    }, [own.picture, onLeave, toast, t]);
    const { saving, create } = useCreate(onCreated);

    const onPin = useCallback((pin: string) => {
        if (profile !== undefined) return updateProfile(profile._id, undefined, undefined, pin);
        onChange({ pin });
    }, [profile, updateProfile, onChange]);

    const onDelete = useCallback(() => {
        if (profile === undefined) return;

        dropChanges();
        own.onRemove();
        deleteProfile(profile._id);
        onLeave();
    }, [profile, dropChanges, own.onRemove, deleteProfile, onLeave]);

    if (isNew ? atLimit : profile === undefined) {
        return <Navigate to={LIST} replace={true} />;
    }

    const isLocked = profile?.isMaster !== true && profile?.locked === true;
    // What the account holds is the same on every device. What this device holds stays on it.
    const ofAccount = profile !== undefined && isOfAccount(profile._id);
    const hasMore = profile?.isMaster !== true || profile.hasPin || userProfiles.length > 1;
    const name = fields.name.trim() || profile?.name || t('SETTINGS_GROUP_NEW_PROFILE');

    if (section === 'addons' && !isLocked && loaded?._id === profileId && loaded.isMaster === false) {
        return (
            <div className={styles['sheet']}>
                <Page
                    title={t('USER_PROFILES_CUSTOMIZE_ADDONS_CATALOGS')}
                    scope={t('SETTINGS_PROFILE_SCOPE', { name })}
                    scopeIcon={'person-outline'}
                    back={{ href: `#${LIST}/${profileId}/more`, label: t('PROFILE_MORE') }}
                    onBack={(event) => {
                        event.preventDefault();
                        goBack(`${LIST}/${profileId}/more`);
                    }}
                >
                    <Customize profile={loaded} contentSettings={manager.profileData.contentSettings as unknown as ContentSettings} />
                </Page>
            </div>
        );
    }

    if (section === 'more' && !isLocked) {
        return (
            <div className={styles['sheet']}>
                <Page
                    title={t('PROFILE_MORE')}
                    scope={ofAccount ? t('SETTINGS_PROFILE_SCOPE', { name }) : null}
                    scopeIcon={'person-outline'}
                    back={{ href: `#${LIST}/${profileId}`, label: name }}
                    onBack={(event) => {
                        event.preventDefault();
                        goBack(`${LIST}/${profileId}`);
                    }}
                >
                    <More profile={profile} ofAccount={ofAccount} fields={fields} onChange={onChange} onOpen={onOpen} />
                </Page>
            </div>
        );
    }

    return (
        <Form
            profile={profile}
            fields={fields}
            cassette={cassette}
            picture={own.picture ?? picture}
            hasOwnPicture={own.picture !== null}
            more={ofAccount ? t('PROFILE_MORE_TEXT') : hasMore ? t('PROFILE_MORE_TEXT_HERE') : null}
            locked={isLocked}
            saving={saving}
            onChange={onChange}
            onPicture={own.onUse}
            onPictureRemove={own.onRemove}
            onPin={onPin}
            onOpen={onOpen}
            onSave={() => create(fields)}
            onDelete={onDelete}
            onLeave={onLeave}
        />
    );
};

export default EditProfile;
