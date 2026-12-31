// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { useAvatar } from 'stremio/common/useAvatar';
import { Avatar, Button } from 'stremio/components';
import ClosedMark from 'stremio/components/ClosedMark';
import styles from './ProfileStrip.less';

type Props = {
    profile: UserProfile,
    selected: boolean,
    onSelect: (event: React.MouseEvent<HTMLDivElement>) => void,
};

const ProfileCard = ({ profile, selected, onSelect }: Props) => {
    const { t } = useTranslation();
    const { avatarUrl } = useAvatar({
        owner: profile._id,
        profileAvatar: profile.avatar,
        profileGravatar: profile.gravatar,
    });

    return (
        <Button
            className={classNames(styles['card'], { [styles['selected']]: selected, [styles['locked']]: profile.locked })}
            title={profile.name}
            aria-pressed={selected}
            data-profile={profile._id}
            onClick={onSelect}
        >
            <Avatar className={styles['avatar']} src={avatarUrl} />
            <div className={styles['name']} dir={'auto'}>{profile.name}</div>
            <div className={styles['role']}>
                {profile.isMaster ? t('USER_PROFILES_ADMIN') : null}
                {profile.locked ? <ClosedMark /> : null}
            </div>
        </Button>
    );
};

export default ProfileCard;
