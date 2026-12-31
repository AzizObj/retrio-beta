// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { useAvatar } from 'stremio/common/useAvatar';
import { Button } from 'stremio/components';
import ClosedMark from 'stremio/components/ClosedMark';
import ProfilePicture from 'stremio/components/ProfilePicture';
import styles from './People.less';

type Props = {
    profile: UserProfile,
    // Nobody looks after others when there are none.
    alone: boolean,
    active: boolean,
    onPoint: (id: string, element: HTMLElement) => void,
    onChoose: (profile: UserProfile) => void,
};

const Person = ({ profile, alone, active, onPoint, onChoose }: Props) => {
    const { t } = useTranslation();
    const { _id: id, name, hasPin, locked } = profile;
    const isAdmin = profile.isMaster && !alone;
    const { cassette, picture } = useAvatar({ owner: id, profileAvatar: profile.avatar, profileGravatar: profile.gravatar });
    const onPointed = (event: React.SyntheticEvent) => onPoint(id, event.currentTarget as HTMLElement);

    return (
        <div className={styles['place']} role={'listitem'}>
            <Button
                className={classNames(styles['person'], { [styles['active']]: active, [styles['closed']]: locked })}
                aria-label={[name, isAdmin ? t('USER_PROFILES_ADMIN') : null, hasPin ? t('PROFILE_PIN') : null, locked ? t('PROFILE_CLOSED') : null].filter(Boolean).join(', ')}
                aria-disabled={locked}
                data-active={active ? true : undefined}
                data-autofocus={active ? true : undefined}
                activateOnSpace={true}
                onMouseEnter={onPointed}
                onFocus={onPointed}
                onClick={() => onChoose(profile)}
            >
                <div className={styles['glow']} />
                <ProfilePicture className={styles['picture']} cassette={cassette} picture={picture} />
                <span className={styles['name']} dir={'auto'}>{name}</span>
                <span className={styles['facts']}>
                    {isAdmin ? <span className={styles['fact']}>{t('USER_PROFILES_ADMIN')}</span> : null}
                    {hasPin ? <span className={styles['fact']}><Icon className={styles['icon']} name={'lock'} />{t('PROFILE_PIN')}</span> : null}
                    {locked ? <ClosedMark /> : null}
                </span>
            </Button>
        </div>
    );
};

export default Person;
