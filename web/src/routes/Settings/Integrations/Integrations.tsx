// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform, useToast } from 'stremio/common';
import type { useTrakt } from 'stremio/common/Trakt';
import { Group, Row, RowButton } from '../components';
import FilmsRow from './FilmsRow';
import RatingsRow from './RatingsRow';
import TraktRow from './TraktRow';

type Props = {
    profile: Profile,
    trakt: ReturnType<typeof useTrakt>,
};

const Integrations = ({ profile, trakt }: Props) => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const toast = useToast();

    const onCalendarSubscribe = useCallback(() => {
        if (!profile.auth) return;

        const protocol = platform.name === 'ios' ? 'webcal' : 'https';
        const url = `${protocol}://www.strem.io/calendar/${profile.auth.user._id}.ics`;
        platform.openExternal(url);

        toast.show({
            type: 'success',
            title: platform.name === 'ios' ?
                t('SETTINGS_SUBSCRIBE_CALENDAR_IOS_TOAST') :
                t('SETTINGS_SUBSCRIBE_CALENDAR_TOAST'),
            timeout: 25000
        });
    }, [profile.auth, t]);

    return (
        <Group>
            <TraktRow profile={profile} connection={trakt} />
            <FilmsRow />
            <RatingsRow />
            {
                // It comes from the servers of Stremio, which know nobody without an account there.
                profile.auth !== null ?
                    <Row rowId={'calendar'} label={t('SETTINGS_SUBSCRIBE_CALENDAR')} description={t('SETTINGS_CALENDAR_DESC')} icon={'calendar'} stackOnPhone={true}>
                        <RowButton label={t('SETTINGS_CALENDAR_SUBSCRIBE')} onClick={onCalendarSubscribe} />
                    </Row>
                    :
                    null
            }
        </Group>
    );
};

export default Integrations;
