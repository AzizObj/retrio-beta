// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { useAvatar } from 'stremio/common/useAvatar';
import { Avatar, Button } from 'stremio/components';
import ClosedMark from 'stremio/components/ClosedMark';
import styles from './ProfileList.less';

type Props = {
    profile: UserProfile,
    onOpen: (id: string) => void,
};

const ProfileRow = ({ profile, onOpen }: Props) => {
    const { t } = useTranslation();
    const { avatarUrl } = useAvatar({ owner: profile._id, profileAvatar: profile.avatar, profileGravatar: profile.gravatar });
    const facts = [profile.isMaster ? t('USER_PROFILES_ADMIN') : null, profile.hasPin ? t('PROFILE_PIN') : null].filter(Boolean).join(' · ');

    return (
        <Button className={styles['row']} activateOnSpace={true} onClick={() => onOpen(profile._id)}>
            <Avatar className={styles['avatar']} src={avatarUrl} />
            <div className={styles['words']}>
                <p className={styles['name']} dir={'auto'}>{profile.name}</p>
                {facts !== '' ? <p className={styles['facts']}>{facts}</p> : null}
            </div>
            {profile.locked ? <ClosedMark /> : null}
            <Icon className={styles['arrow']} name={'chevron-forward'} />
        </Button>
    );
};

export default ProfileRow;
