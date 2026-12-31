// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import ProfileCard from './ProfileCard';
import styles from './ProfileStrip.less';

type Props = {
    profiles: UserProfile[],
    selected: string,
    canAdd: boolean,
    addLabel: string,
    onPick: (id: string) => void,
};

const ProfileStrip = ({ profiles, selected, canAdd, addLabel, onPick }: Props) => {
    const { t } = useTranslation();

    const onSelect = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        onPick(event.currentTarget.dataset.profile ?? '');
    }, [onPick]);

    return (
        <nav className={styles['strip']} aria-label={t('USER_PROFILES_MANAGE_PROFILES')}>
            {
                profiles.map((profile) => (
                    <ProfileCard key={profile._id} profile={profile} selected={profile._id === selected} onSelect={onSelect} />
                ))
            }
            {
                canAdd &&
                    <Button
                        className={classNames(styles['card'], { [styles['selected']]: selected === 'add' })}
                        title={addLabel}
                        aria-pressed={selected === 'add'}
                        data-profile={'add'}
                        onClick={onSelect}
                    >
                        <div className={styles['add']}>
                            <Icon className={styles['icon']} name={'add'} />
                        </div>
                        <div className={styles['name']}>{addLabel}</div>
                    </Button>
            }
        </nav>
    );
};

export default ProfileStrip;
