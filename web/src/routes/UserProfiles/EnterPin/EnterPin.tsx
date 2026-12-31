// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import isPageCovered from 'stremio/common/closesFirst';
import { useAvatar } from 'stremio/common/useAvatar';
import useCutText from 'stremio/common/useCutText';
import { Button, PinCode } from 'stremio/components';
import ProfilePicture from 'stremio/components/ProfilePicture';
import useGamepadPin from './useGamepadPin';
import styles from './EnterPin.less';

type Props = {
    profile: UserProfile,
    busy: boolean,
    error: string | null,
    onPin: (pin: string) => void,
    onSomeoneElse: () => void,
};

const LENGTH = 4;

const EnterPin = ({ profile, busy, error, onPin, onSomeoneElse }: Props) => {
    const { t } = useTranslation();
    const [pin, setPin] = useState('');
    const { cassette, picture } = useAvatar({ owner: profile._id, profileAvatar: profile.avatar, profileGravatar: profile.gravatar });
    const hello = t('PROFILES_HELLO', { name: profile.name });
    const helloRef = useCutText<HTMLHeadingElement>(hello);

    // It was not that one, so the boxes are empty again.
    useEffect(() => {
        if (error !== null) setPin('');
    }, [error]);

    // The fourth number is enough.
    const onChange = (pin: string) => {
        if (busy) return;

        setPin(pin);
        if (pin.length === LENGTH) onPin(pin);
    };

    const guess = useGamepadPin(pin, onChange, onSomeoneElse);

    // Wherever the keyboard is: a press beside the boxes takes it away from them.
    const leaveRef = useRef(onSomeoneElse);
    leaveRef.current = onSomeoneElse;
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || isPageCovered()) return;
            event.preventDefault(); // The window stays as large as it is.
            leaveRef.current();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, []);

    return (
        <div className={classNames(styles['page'], 'animation-fade-in')}>
            <div className={styles['art']} aria-hidden={true}>
                <img className={styles['tape']} src={require('stremio/components/Moment/art/tape.svg')} alt={''} />
                <ProfilePicture className={styles['picture']} cassette={cassette} picture={picture} />
            </div>
            <h1 ref={helloRef} className={styles['hello']}>{hello}</h1>
            <p className={styles['text']}>{t(guess === null ? 'PROFILES_TYPE_PIN' : 'PROFILES_TURN_PIN')}</p>
            <PinCode className={styles['pin']} label={t('PROFILES_TYPE_PIN')} value={pin} guess={guess} autoFocus={true} disabled={busy} error={error} onChange={onChange} />
            <Button className={styles['key']} activateOnSpace={true} onClick={onSomeoneElse}>{t('PROFILES_SOMEONE_ELSE')}</Button>
        </div>
    );
};

export default EnterPin;
