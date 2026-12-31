// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { getGravatarUrl } from 'stremio/common/gravatar';
import { useAvatar } from 'stremio/common/useAvatar';
import { Button } from 'stremio/components';
import ProfilePicture from 'stremio/components/ProfilePicture';
import { isClosed, type Guest } from './useGuests';
import styles from './Who.less';

type PersonProps = {
    guest: Guest,
    onPress: (guest: Guest) => void,
};

const Person = ({ guest, onPress }: PersonProps) => {
    const { t } = useTranslation();
    const { id, name, avatar, gravatarHash, isMine, isComing } = guest;
    const { cassette, picture } = useAvatar({ owner: id, profileAvatar: avatar ?? undefined, profileGravatar: getGravatarUrl(gravatarHash) });
    const closed = isClosed(guest);
    return (
        <Button
            className={classNames(styles['person'], { [styles['coming']]: isComing })}
            role={closed ? 'button' : 'checkbox'}
            aria-checked={closed ? undefined : isComing}
            aria-label={closed ? `${name}, ${t('PROFILE_PIN')}` : name}
            aria-disabled={isMine && !closed}
            activateOnSpace={true}
            onClick={() => onPress(guest)}
        >
            <span className={styles['cover']}>
                <ProfilePicture className={styles['picture']} cassette={cassette} picture={picture} />
                {closed || isComing ? <span className={classNames(styles['mark'], { [styles['closed']]: closed })}><Icon className={styles['icon']} name={closed ? 'lock' : 'checkmark'} /></span> : null}
            </span>
            <span className={styles['name']} dir={'auto'}>{name}</span>
        </Button>
    );
};

type Props = {
    guests: Guest[],
    onPress: (guest: Guest) => void,
};

// Their names are written on the tape. Whoever stays behind loses the color.
const Who = ({ guests, onPress }: Props) => (
    <div className={styles['who']} style={{ '--count': guests.length } as React.CSSProperties}>
        {guests.map((guest) => <Person key={guest.id} guest={guest} onPress={onPress} />)}
    </div>
);

export default Who;
