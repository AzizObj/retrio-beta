// Copyright (C) 2017-2025 Smart code 203358507

import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { useProfiles, withCoreSuspender } from 'stremio/common';
import { takeWanted } from 'stremio/common/People';
import useProfile from 'stremio/common/useProfile';
import { Button } from 'stremio/components';
import { useCore } from 'stremio/core';
import { useContentGamepadNavigation } from 'stremio/services/GamepadNavigation';
import EnterPin from './EnterPin';
import People from './People';
import styles from './UserProfiles.less';

type Props = {
    // Both are there only while the app is locked.
    onRequestDownloads?: () => void,
    onCurrentProfileSelected?: () => void,
};

// Only while the people are there: whoever types a PIN needs the gamepad for the numbers.
const Gamepad = ({ page }: { page: React.RefObject<HTMLDivElement> }) => {
    useContentGamepadNavigation(page, 'user-profiles');
    return null;
};

const UserProfiles = ({ onRequestDownloads, onCurrentProfileSelected }: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const core = useCore();
    const { auth } = useProfile();
    const { userProfiles, canManageProfiles, atLimit, asksPinHere, switchProfile } = useProfiles();
    const [asked, setAsked] = useState<UserProfile | null>(null);
    const [opening, setOpening] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const locked = onCurrentProfileSelected !== undefined;
    const pageRef = useRef<HTMLDivElement>(null);

    // The next page comes by itself when the profile is open. Only a refusal comes back here.
    useEffect(() => {
        const onError = (source: CoreEvent, error: CoreEventError) => {
            if (source.event !== 'ProfileSwitched') return;

            setOpening(false);
            setError(t(asked !== null && error.type === 'API' ? 'PROFILES_WRONG_PIN' : 'PROFILES_NOT_OPENED'));
        };

        core.on('error', onError);
        return () => {
            core.off('error', onError);
        };
    }, [core, asked, t]);

    const onHere = useCallback(() => {
        onCurrentProfileSelected ? onCurrentProfileSelected() : navigate('/');
    }, [onCurrentProfileSelected, navigate]);

    const open = useCallback(async (profile: UserProfile, pin?: string) => {
        setError(null);
        setOpening(true);
        const answer = await switchProfile(profile, pin).catch((error) => {
            console.error('UserProfiles', error);
            return 'failed';
        });
        if (answer === 'waiting') return;

        setOpening(false);
        if (answer === 'here') onHere();
        else setError(t(answer === 'refused' ? 'PROFILES_WRONG_PIN' : 'PROFILES_NOT_OPENED'));
    }, [switchProfile, onHere, t]);

    const onChoose = useCallback((profile: UserProfile) => {
        if (profile.locked || opening) return;

        if (asksPinHere(profile)) {
            setError(null);
            setAsked(profile);
        } else if (profile.selected) {
            onHere();
        } else {
            open(profile);
        }
    }, [opening, asksPinHere, onHere, open]);

    const onPin = useCallback((pin: string) => {
        if (asked !== null) open(asked, pin);
    }, [asked, open]);

    // They were chosen in somebody else's room, where nobody could open them.
    useEffect(() => {
        const wanted = takeWanted();
        const profile = userProfiles.find(({ _id }) => _id === wanted);
        if (profile !== undefined) onChoose(profile);
    }, [userProfiles, onChoose]);

    const onSomeoneElse = useCallback(() => {
        setAsked(null);
        setOpening(false);
        setError(null);
    }, []);

    const onLogout = useCallback(() => {
        core.transport.dispatch({ action: 'Ctx', args: { action: 'Logout' } });
    }, [core]);

    if (asked !== null) {
        return <EnterPin key={asked._id} profile={asked} busy={opening} error={error} onPin={onPin} onSomeoneElse={onSomeoneElse} />;
    }

    return (
        <div ref={pageRef} className={classNames(styles['page'], 'animation-fade-in')}>
            <Gamepad page={pageRef} />
            <h1 className={styles['title']}>{t('USER_PROFILES_SWITCH_PROFILE_TITLE')}</h1>
            <People profiles={userProfiles} onChoose={onChoose} />
            <p className={styles['error']} role={'alert'}>{error}</p>
            <div className={styles['keys']}>
                {
                    // Behind the lock anyone could make a profile, and go around the PIN with it.
                    canManageProfiles && !locked && !atLimit ?
                        <Button className={styles['key']} activateOnSpace={true} onClick={() => navigate('/settings/manage-profiles/add', { state: { inside: true } })}>
                            <Icon className={styles['icon']} name={'add'} />
                            {t('PROFILES_ADD')}
                        </Button>
                        :
                        null
                }
                {
                    onRequestDownloads !== undefined ?
                        <Button className={styles['key']} activateOnSpace={true} onClick={onRequestDownloads}>
                            <Icon className={styles['icon']} name={'download'} />
                            {t('DOWNLOADS')}
                        </Button>
                        :
                        null
                }
                {auth !== null ? <Button className={styles['key']} activateOnSpace={true} onClick={onLogout}>{t('LOG_OUT')}</Button> : null}
            </div>
        </div>
    );
};

export default withCoreSuspender(UserProfiles);
