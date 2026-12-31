// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useCore } from 'stremio/core';
import { usePlatform } from 'stremio/common/Platform';
import { PERSON } from 'stremio/common/People';
import { useProfiles } from 'stremio/common/useProfiles';
import { Avatar } from 'stremio/components';
import { Group, Row, RowButton } from '../components';
import useIdentity from '../useIdentity';
import useInstalled from '../useInstalled';
import AvatarRow from './AvatarRow';
import BackupRow from './BackupRow';
import SyncRow from './SyncRow';
import MoveRow from './MoveRow';
import styles from './Account.less';

type Props = {
    profile: Profile,
    dataExport: {
        loading: boolean,
        start: () => void,
    },
};

export const ACCOUNT_SETTINGS_URL ='https://www.stremio.com/acc-settings';

const Account = ({ profile, dataExport }: Props) => {
    const { t } = useTranslation();
    const core = useCore();
    const { shell } = usePlatform();
    const installed = useInstalled();
    const { userProfiles, accountProfiles } = useProfiles();

    const { name, avatarUrl, cassette, avatarOwner, currentProfile } = useIdentity(profile);
    const switchable = userProfiles.length > 1;
    // Signing out touches only the profiles of the account. The people of this device stay.
    const multi = accountProfiles.length > 1;
    const admin = currentProfile?.isMaster !== false;

    const onLogout = useCallback(() => {
        core.transport.dispatch({
            action: 'Ctx',
            args: {
                action: 'Logout'
            }
        });
    }, []);

    const identityHint = () => {
        if (profile.auth === null) return t('SETTINGS_ACCOUNT_ON_DEVICE');
        if (!admin) return installed ? t('SETTINGS_ACCOUNT_MEMBER_HINT_ON_DEVICE') : t('SETTINGS_ACCOUNT_MEMBER_HINT_IN_BROWSER');
        if (multi) return installed ? t('SETTINGS_LOG_OUT_ALL_PROFILES_ON_DEVICE') : t('SETTINGS_LOG_OUT_ALL_PROFILES_IN_BROWSER');
        return null;
    };

    const hint = identityHint();

    return (
        <React.Fragment>
            <Group>
                <div className={styles['identity']}>
                    <Avatar className={styles['avatar']} src={avatarUrl} />
                    <div className={styles['text']}>
                        <div className={styles['name']} title={name}>
                            {name}
                        </div>
                        {
                            hint &&
                                <div className={styles['hint']}>{hint}</div>
                        }
                    </div>
                    <div className={styles['actions']}>
                        {
                            switchable &&
                                <RowButton icon={'replay'} label={t('USER_PROFILES_SWITCH_PROFILE')} href={'#/user-profiles'} />
                        }
                        {
                            profile.auth !== null &&
                                <RowButton icon={'exit'} label={t('LOG_OUT')} onClick={onLogout} />
                        }
                    </div>
                </div>
                <AvatarRow owner={avatarOwner} name={currentProfile?.name ?? name} cassette={cassette} />
            </Group>
            {
                profile?.auth?.user && admin &&
                    <Group title={t('SETTINGS_GROUP_PLAN_SECURITY')}>
                        <Row
                            rowId={'plan'}
                            label={t('SETTINGS_ACCOUNT_SETTINGS')}
                            description={t('SETTINGS_PLAN_FREE_DESC')}
                            stackOnPhone={true}
                        >
                            <RowButton
                                label={t('PROFILE_OPEN')}
                                href={ACCOUNT_SETTINGS_URL}
                                external={true}
                            />
                        </Row>
                        {
                            profile.auth.user.email &&
                                <Row rowId={'password'} label={t('PASSWORD')} description={t('SETTINGS_PASSWORD_DESC')} stackOnPhone={true}>
                                    <RowButton
                                        label={t('SETTINGS_CHANGE_PASSWORD')}
                                        href={`https://www.strem.io/reset-password/${profile.auth.user.email}`}
                                        external={true}
                                    />
                                </Row>
                        }
                    </Group>
            }
            <Group title={t('SETTINGS_GROUP_YOUR_DATA')}>
                {
                    profile?.auth?.user &&
                        <Row
                            rowId={'export'}
                            label={t('SETTINGS_DATA_EXPORT')}
                            description={multi ? t('SETTINGS_DATA_EXPORT_PROFILE_DESC', { name: currentProfile?.name ?? '' }) : t('WEBSITE_DATA_EXPORT_DESCRIPTION')}
                            stackOnPhone={true}
                        >
                            <RowButton label={t('SETTINGS_DATA_EXPORT_BUTTON')} disabled={dataExport.loading} onClick={dataExport.start} />
                        </Row>
                }
                {
                    // The first person looks after the device, and the folder is on it.
                    PERSON === null && shell.capabilities.syncFolder ? <SyncRow /> : null
                }
                <BackupRow />
                {
                    profile.auth === null || admin ? <MoveRow isGuest={profile.auth === null} /> : null
                }
            </Group>
            {
                profile?.auth?.user && admin &&
                    <Group>
                        <Row
                            rowId={'deletion'}
                            label={t('SETTINGS_ACCOUNT_DELETION')}
                            description={profile.hasPremium ? t('SETTINGS_ACCOUNT_DELETION_SUPPORTERS_DESC') : t('SETTINGS_ACCOUNT_DELETION_DESC')}
                            stackOnPhone={true}
                        >
                            <RowButton
                                variant={'danger'}
                                label={t('SETTINGS_DELETE_ACCOUNT')}
                                href={ACCOUNT_SETTINGS_URL}
                                external={true}
                            />
                        </Row>
                    </Group>
            }
        </React.Fragment>
    );
};

export default Account;
