// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { MAX_PEOPLE } from 'stremio/common/People';
import { useProfiles } from 'stremio/common/useProfiles';
import { Group, RowButton } from '../../components';
import ProfileRow from './ProfileRow';
import styles from './ProfileList.less';

const ProfileList = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { userProfiles, atLimit } = useProfiles();
    const onOpen = (id: string) => navigate(`/settings/manage-profiles/${id}`, { state: { inside: true } });

    return (
        <React.Fragment>
            <Group>
                {userProfiles.map((profile) => <ProfileRow key={profile._id} profile={profile} onOpen={onOpen} />)}
            </Group>
            <div className={styles['foot']}>
                {
                    !atLimit ?
                        <RowButton icon={'add'} label={t('PROFILES_ADD')} onClick={() => onOpen('add')} />
                        :
                        <p className={styles['limit']}>{t('SETTINGS_PROFILES_LIMIT', { count: MAX_PEOPLE })}</p>
                }
            </div>
        </React.Fragment>
    );
};

export default ProfileList;
