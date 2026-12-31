// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Message from 'stremio/components/Message';
import { useProfile } from 'stremio/common';
import { useProfiles } from 'stremio/common/useProfiles';
import EpisodePicker from '../EpisodePicker';
import InstallAddons from './InstallAddons';
import PanelKey from './PanelKey';
import styles from './EmptyStreams.less';

// Those of the app itself know only a few free films.
const isSource = ({ flags, manifest }: Addon) => flags.official !== true && (manifest.resources as (string | { name: string })[])
    .some((resource) => (typeof resource === 'string' ? resource : resource.name) === 'stream');

type Props = {
    className?: string,
    // Some addon was asked, but it has nothing.
    hasAddons: boolean,
    // They could not answer, which another add-on does not change.
    failed: boolean,
    video: Video | null,
    type: string,
    onEpisodeSearch?: (season: number, episode: number) => void,
    onRetry?: () => void,
};

const EmptyStreams = ({ className, hasAddons, failed, video, type, onEpisodeSearch, onRetry }: Props) => {
    const { t } = useTranslation();
    const { features, addons } = useProfile();
    const { currentProfile } = useProfiles();
    const hasSource = addons.some(isSource);

    const renderMessage = () => {
        if (failed) return (
            <Message label={`${t('SEARCH_NO_ANSWER')}. ${t('SEARCH_NO_ANSWER_TEXT')}`}>
                {onRetry !== undefined && <PanelKey icon={'reset'} label={t('TRY_AGAIN')} onClick={onRetry} />}
            </Message>
        );
        if (!hasSource) return (
            <Message label={t('SOURCES_NEED_ADDON')}>
                {currentProfile?.canManageAddons !== false && <PanelKey icon={'addons'} label={t('START_LINK')} href={'#/start/service'} />}
            </Message>
        );
        if (hasAddons) return (
            <Message label={t('NO_STREAM')}>
                <InstallAddons video={video} />
            </Message>
        );
        return (
            <Message label={t(features.catalogWeights ? 'CONTENT_SETTINGS_NO_STREAMS_HINT' : 'ERR_NO_ADDONS_FOR_STREAMS')}>
                <InstallAddons video={video} isNeeded={true} />
            </Message>
        );
    };

    return (
        <div className={classNames(className, styles['message'])}>
            {
                // Nobody can answer for another episode either while there is no source at all.
                hasSource && type === 'series' && typeof onEpisodeSearch === 'function' ?
                    <EpisodePicker seriesId={video?.id ?? ''} onSubmit={onEpisodeSearch} />
                    :
                    null
            }
            {
                hasAddons && video?.upcoming ?
                    <div className={styles['upcoming']}>{t('UPCOMING')}...</div>
                    :
                    null
            }
            {renderMessage()}
        </div>
    );
};

export default EmptyStreams;
