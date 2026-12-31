// Copyright (C) 2017-2026 Smart code 203358507

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { languageNames, usePlatform } from 'stremio/common';
import { offeredLanguages, toInterfaceLanguage } from 'stremio/common/offeredLanguages';
import { toSubtitleLanguage } from 'stremio/common/subtitleLanguages';
import { useProfiles } from 'stremio/common/useProfiles';
import { SearchField } from '../components';
import { PAGES } from '../constants';
import AccountRow from '../AccountRow';
import Rack from '../Rack';
import type { SettingsGroup } from '../useSettingsPages';
import styles from './Hub.less';

const LANGUAGES_NAMES: Record<string, string> = languageNames;

type Props = {
    groups: SettingsGroup[],
    profile: Profile,
    streamingServer: StreamingServer,
    hasTrakt: boolean,
    query: string,
    results: React.ReactNode,
    onQueryChange: (event: React.ChangeEvent<HTMLInputElement>) => void,
    onOpenPage: (event: React.MouseEvent<HTMLDivElement>) => void,
};

const Hub = ({ groups, profile, streamingServer, hasTrakt, query, results, onQueryChange, onOpenPage }: Props) => {
    const { t } = useTranslation();
    const platform = usePlatform();

    const { userProfiles, currentProfile } = useProfiles();

    const summaries = useMemo<Record<string, string | null>>(() => {
        const { settings } = profile;
        const language = toInterfaceLanguage(settings.interfaceLanguage);
        const subtitlesLanguage = LANGUAGES_NAMES[toSubtitleLanguage(settings.subtitlesLanguage) ?? ''] ?? t('NONE');

        const deviceSummary = () => {
            if (platform.shell.active) {
                return settings.hardwareDecoding ? t('SETTINGS_SUMMARY_HWDEC_ON') : t('SETTINGS_SUMMARY_HWDEC_OFF');
            }

            return settings.surroundSound ? t('SETTINGS_SUMMARY_SURROUND_ON') : t('SETTINGS_SUMMARY_SURROUND_OFF');
        };

        const streamingSummary = () => {
            switch (streamingServer.settings?.type) {
                case 'Ready': return t('SETTINGS_SUMMARY_SERVER_ONLINE');
                case 'Err': return t('SETTINGS_SUMMARY_SERVER_OFFLINE');
                default: return null;
            }
        };

        const contentSummary = () => {
            const groups = [
                ...(profile.features.catalogWeights && currentProfile?.canManageAddons ? [t('ORGANIZE_CONTENT')] : []),
                ...(profile.features.streamPresets ? [t('SETTINGS_FILTER_STREAMS')] : []),
            ];

            return groups.length === 1 ? groups[0] : t('SETTINGS_SUMMARY_CONTENT');
        };

        return {
            [PAGES.INTERFACE]: offeredLanguages.find(({ codes }) => codes[0] === language)?.name ?? language,
            [PAGES.CONTENT]: contentSummary(),
            [PAGES.PLAYER]: t('SETTINGS_SUMMARY_SUBTITLES', { language: subtitlesLanguage }),
            [PAGES.INTEGRATIONS]: hasTrakt ? t('SETTINGS_SUMMARY_TRAKT_CONNECTED') : t('SETTINGS_SUMMARY_INTEGRATIONS'),
            [PAGES.DEVICE]: deviceSummary(),
            [PAGES.STREAMING]: streamingSummary(),
            [PAGES.PROFILES]: t('SETTINGS_SUMMARY_PROFILES', { count: userProfiles?.length ?? 0 }),
            [PAGES.HELP]: t('SETTINGS_SUMMARY_HELP'),
        };
    }, [t, profile, currentProfile?.canManageAddons, userProfiles?.length, platform.shell.active, streamingServer.settings, hasTrakt]);

    return (
        <div className={styles['hub']}>
            <AccountRow profile={profile} onClick={onOpenPage} />
            <SearchField value={query} onChange={onQueryChange} />
            {results ?? <Rack groups={groups} summaries={summaries} selected={null} onOpen={onOpenPage} />}
        </div>
    );
};

export default Hub;
