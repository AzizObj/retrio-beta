// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useProfile } from 'stremio/common';
import { useProfiles } from 'stremio/common/useProfiles';
import { Choice, Group, KeySwitch, Row, RowButton } from '../../components';
import useInstalled from '../../useInstalled';
import useProfileLockTimeout from '../useProfileLockTimeout';
import type { Fields } from './fields';

type Props = {
    // Nothing for a new one.
    profile?: UserProfile,
    ofAccount: boolean,
    fields: Fields,
    onChange: (changes: Partial<Fields>) => void,
    onOpen: (section: string) => void,
};

const More = ({ profile, ofAccount, fields, onChange, onOpen }: Props) => {
    const { t } = useTranslation();
    const account = useProfile();
    const installed = useInstalled();
    const { userProfiles } = useProfiles();
    const lockTimeout = useProfileLockTimeout(account);
    const child = profile === undefined || profile.isMaster === false;

    return (
        <React.Fragment>
            {
                child &&
                    <Group title={t('SETTINGS_GROUP_ADDONS_CATALOGS')}>
                        {
                            profile === undefined &&
                                <KeySwitch label={t('USER_PROFILES_CLONE_ADDONS')} description={t('USER_PROFILES_CLONE_ADDONS_DESCRIPTION')} checked={fields.cloneAddons} onClick={() => onChange({ cloneAddons: !fields.cloneAddons })} />
                        }
                        <KeySwitch label={t('USER_PROFILES_ALLOW_MANAGE_ADDONS')} checked={fields.canManageAddons} onClick={() => onChange({ canManageAddons: !fields.canManageAddons })} />
                        {
                            profile !== undefined && ofAccount &&
                                <Row label={t('USER_PROFILES_CUSTOMIZE_ADDONS_CATALOGS')} description={t('SETTINGS_ADDONS_COUNT', { count: profile.addons?.length ?? 0 })}>
                                    <RowButton label={t('PROFILE_OPEN')} onClick={() => onOpen('addons')} />
                                </Row>
                        }
                    </Group>
            }
            {
                profile !== undefined && ofAccount &&
                    <Group title={t('Library')}>
                        <Row label={t('SETTINGS_IMPORT_ACCOUNT')} description={t('SETTINGS_IMPORT_ACCOUNT_DESC')} stackOnPhone={true}>
                            <RowButton label={t('SETTINGS_IMPORT_ACCOUNT_ACTION')} href={`#/settings/manage-profiles/import/${profile._id}`} />
                        </Row>
                    </Group>
            }
            {
                profile !== undefined && (profile.hasPin || (userProfiles?.length ?? 0) > 1) &&
                    <Group title={t('SETTINGS_GROUP_SECURITY')}>
                        <Choice
                            label={t('SETTINGS_PROFILE_LOCK_TIMEOUT')}
                            description={installed ? t('SETTINGS_SCOPE_SHARED_ON_DEVICE') : t('SETTINGS_SCOPE_SHARED_IN_BROWSER')}
                            {...lockTimeout}
                        />
                    </Group>
            }
        </React.Fragment>
    );
};

export default More;
