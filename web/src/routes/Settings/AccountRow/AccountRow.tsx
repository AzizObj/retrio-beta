// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { Avatar, Button } from 'stremio/components';
import { PAGES } from '../constants';
import useIdentity from '../useIdentity';
import styles from './AccountRow.less';

type Props = {
    className?: string,
    profile: Profile,
    onClick?: (event: React.MouseEvent<HTMLDivElement>) => void,
};

const AccountRow = ({ className, profile, onClick }: Props) => {
    const { t } = useTranslation();

    const { avatarUrl, currentProfile } = useIdentity(profile);
    const member = currentProfile?.isMaster === false;

    const label = () => {
        if (profile.auth === null) return { title: currentProfile?.name ?? t('SETTINGS_ACCOUNT_GUEST'), caption: t('SETTINGS_ACCOUNT_YOURS') };
        const caption = member ? t('SETTINGS_PROFILE_ON_ACCOUNT') : profile.auth.user.email;
        if (currentProfile?.name) return { title: currentProfile.name, caption };
        return { title: t('ACCOUNT'), caption };
    };

    const { title, caption } = label();

    return (
        <Button
            className={classNames(className, styles['account-row'])}
            href={`#/settings/${PAGES.ACCOUNT}`}
            title={profile.auth === null || member ? title : profile.auth.user.email}
            data-page={PAGES.ACCOUNT}
            onClick={onClick}
        >
            <Avatar className={styles['avatar']} src={avatarUrl} />
            <div className={styles['text']}>
                <div className={styles['title']}>{title}</div>
                <div className={styles['caption']}>{caption}</div>
            </div>
            <Icon className={styles['chevron']} name={'chevron-forward'} />
        </Button>
    );
};

export default AccountRow;
