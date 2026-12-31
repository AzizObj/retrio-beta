// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useProfiles } from 'stremio/common/useProfiles';
import { Group } from '../components';
import useInstalled from '../useInstalled';
import { ContentSettings } from './ContentSettings';
import { StreamFilterPresets } from './StreamFilterPresets';

type Props = {
    profile: Profile,
    ctx: Ctx,
};

const Content = ({ profile, ctx }: Props) => {
    const { t } = useTranslation();
    const { userProfiles, currentProfile } = useProfiles();
    const installed = useInstalled();

    const presetsScope = () => {
        if ((userProfiles?.length ?? 0) > 1) {
            const name = currentProfile?.name ?? '';
            return installed ? t('SETTINGS_STREAM_PRESETS_SCOPE_FOR_ON_DEVICE', { name }) : t('SETTINGS_STREAM_PRESETS_SCOPE_FOR_IN_BROWSER', { name });
        }

        return installed ? t('SETTINGS_STREAM_PRESETS_SCOPE_ON_DEVICE') : t('SETTINGS_STREAM_PRESETS_SCOPE_IN_BROWSER');
    };

    const organize = profile.features.catalogWeights && currentProfile?.canManageAddons ?
        <Group rowId={'organize'} title={t('ORGANIZE_CONTENT')} description={t('CONTENT_SETTINGS_DESCRIPTION')} padded={true}>
            <ContentSettings ctx={ctx} />
        </Group>
        :
        null;
    const presets = profile.features.streamPresets ?
        <Group rowId={'streamPresets'} title={t('SETTINGS_FILTER_STREAMS')} description={presetsScope()} padded={true}>
            <StreamFilterPresets ctx={ctx} />
        </Group>
        :
        null;

    return organize !== null && presets !== null ? <React.Fragment>{organize}{presets}</React.Fragment> : organize ?? presets;
};

export default Content;
