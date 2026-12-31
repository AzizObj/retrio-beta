// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGoBack } from 'stremio-router';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import MultiselectMenu from 'stremio/components/MultiselectMenu';
import SegmentedControl from 'stremio/components/SegmentedControl';
import { useProfile } from 'stremio/common';
import useMediaQuery from 'stremio/common/useMediaQuery';
import useStreamingServer from 'stremio/common/useStreamingServer';
import type { DownloadedFilm } from 'stremio/common/Downloads';
import { asName, formatEpisode, getOwnEpisodeName } from 'stremio/common/format';
import Panel from '../Panel';
import useEpisodeNavigation from '../useEpisodeNavigation';
import Placeholder from '../Placeholder';
import DoubtfulSources from './DoubtfulSources';
import EmptyStreams from './EmptyStreams';
import InstallAddons from './InstallAddons';
import LoadingLine from './LoadingLine';
import OfflineNotice from './OfflineNotice';
import Stream from './Stream';
import NOTES from './notes';
import { DOUBTFUL } from './rightEpisode';
import useStreamsByAddon from './useStreamsByAddon';
import { NOTHING_KNOWN, type Scales } from './weigh';
import { getQualities, getQuality } from './quality';
import styles from './Streams.less';

type Props = {
    streams: MetaDetails['streams'],
    video: Video | null,
    type: string,
    canMarkWatched: boolean,
    film?: DownloadedFilm | null,
    // What each source is worth for the episode.
    scales?: Scales,
    // The one behind the main button.
    playing?: Stream | null,
    // Somebody took this one by hand.
    onPick?: (stream: Stream) => void,
    title?: string,
    onBack?: () => void,
    onEpisodeSearch?: (season: number, episode: number) => void,
    onRetry?: () => void,
};

type ReadyStreamsProps = {
    groups: ReturnType<typeof useStreamsByAddon>['groups'],
    showAddonName: boolean,
    playerType: Settings['playerType'],
    video: Video | null,
    canMarkWatched: boolean,
    film?: DownloadedFilm | null,
    scales: Scales,
    playing: Stream | null,
    onPick?: (stream: Stream) => void,
};

const ReadyStreams = ({ groups, showAddonName, playerType, video, canMarkWatched, film, scales, playing, onPick }: ReadyStreamsProps) => {
    const { t } = useTranslation();
    const streamingServer = useStreamingServer();
    const getNote = (stream: Stream) => {
        const { note } = scales.getWorth(stream);
        return note !== null ? t(NOTES[note]) : null;
    };
    // What is another episode, or only a part of it, stands behind a line at the end. When there is nothing else, it is the list.
    const isDoubtful = (stream: Stream) => typeof stream.externalUrl !== 'string' && scales.getWorth(stream).grade >= DOUBTFUL;
    const all = groups.flatMap(({ streams }) => streams);
    const hasGood = all.some((stream) => typeof stream.externalUrl !== 'string' && !isDoubtful(stream));
    const isAway = (stream: Stream) => hasGood && stream !== playing && isDoubtful(stream);

    const renderGroups = (isShown: (stream: Stream) => boolean) => (
        <React.Fragment>
            {
                groups.filter(({ streams }) => streams.some(isShown)).map(({ addon, name, streams }) => (
                    <section key={addon.transportUrl} className={styles['group']} aria-label={name}>
                        {
                            showAddonName ?
                                <p className={styles['group-label']}>{name}</p>
                                :
                                null
                        }
                        {
                            streams.filter(isShown).map((stream) => (
                                <Stream
                                    key={streams.indexOf(stream)}
                                    stream={stream}
                                    playerType={playerType}
                                    streamingServer={streamingServer}
                                    addonName={name}
                                    addonUrl={addon.transportUrl}
                                    videoId={video?.id}
                                    videoReleased={video?.released}
                                    canMarkWatched={canMarkWatched}
                                    film={film}
                                    note={getNote(stream)}
                                    onPlay={onPick}
                                />
                            ))
                        }
                    </section>
                ))
            }
        </React.Fragment>
    );

    return (
        <React.Fragment>
            {renderGroups((stream) => !isAway(stream))}
            <DoubtfulSources count={all.filter(isAway).length}>{renderGroups(isAway)}</DoubtfulSources>
        </React.Fragment>
    );
};

const ALL_ADDONS_KEY = 'ALL';
const ALL_QUALITIES_KEY = 'ALL';

const Streams = ({ streams, video, type, canMarkWatched, film, scales = NOTHING_KNOWN, playing = null, onPick, title, onBack, onEpisodeSearch, onRetry }: Props) => {
    const { t } = useTranslation();
    const profile = useProfile();
    const isTouch = useMediaQuery('(hover: none) and (pointer: coarse)');
    const goBack = useGoBack();
    const { openVideos } = useEpisodeNavigation();
    const { groups, loadingCount, total, hasAddons, failed } = useStreamsByAddon(streams);
    const [selectedAddon, setSelectedAddon] = useState(ALL_ADDONS_KEY);
    const effectiveSelectedAddon = groups.some(({ addon }) => addon.transportUrl === selectedAddon) ? selectedAddon : ALL_ADDONS_KEY;

    const onVideos = useCallback(() => {
        if (video && typeof video.deepLinks.metaDetailsVideos === 'string') {
            openVideos(video);
        } else {
            goBack();
        }
    }, [video, openVideos, goBack]);

    const options = useMemo(() => {
        return [
            { value: ALL_ADDONS_KEY, label: t('ALL_ADDONS'), count: total },
            ...groups.map(({ addon, name, streams }) => ({
                value: addon.transportUrl,
                label: name,
                count: streams.length,
            })),
        ];
    }, [groups, total, t]);

    const addonGroups = useMemo(() => {
        return effectiveSelectedAddon === ALL_ADDONS_KEY ?
            groups
            :
            groups.filter(({ addon }) => addon.transportUrl === effectiveSelectedAddon);
    }, [groups, effectiveSelectedAddon]);

    const [selectedQuality, setSelectedQuality] = useState(ALL_QUALITIES_KEY);
    const qualities = useMemo(() => getQualities(addonGroups.flatMap(({ streams }) => streams)), [addonGroups]);
    const quality = qualities.length > 1 && qualities.includes(selectedQuality) ? selectedQuality : ALL_QUALITIES_KEY;
    const qualityOptions = useMemo(() => [
        { value: ALL_QUALITIES_KEY, label: t('ALL') },
        ...qualities.map((value) => ({ value, label: value })),
    ], [qualities, t]);
    const visibleGroups = useMemo(() => {
        return quality === ALL_QUALITIES_KEY ?
            addonGroups
            :
            addonGroups
                .map((group) => ({ ...group, streams: group.streams.filter((stream) => getQuality(stream) === quality) }))
                .filter(({ streams }) => streams.length > 0);
    }, [addonGroups, quality]);

    const groupsRef = useRef<HTMLDivElement>(null);
    const hasLastUsed = visibleGroups.some(({ streams }) => streams.some((stream) => stream.lastUsed === true));
    useEffect(() => {
        if (hasLastUsed) {
            groupsRef.current?.querySelector('[data-last-used]')?.scrollIntoView({ block: 'center' });
        }
    }, [hasLastUsed]);

    const loadingLabel = `${loadingCount} ${t('MOBILE_ADDONS_LOADING')}`;
    const name = title ?? (video !== null ? getOwnEpisodeName(video) : null);
    const heading = video !== null || typeof title === 'string' ?
        [video !== null ? formatEpisode(video, t) : null, name && asName(name)].filter((part) => typeof part === 'string' && part.length > 0).join(' · ')
        :
        null;

    const header = (
        <React.Fragment>
            {
                heading !== null ?
                    <div className={styles['title-row']}>
                        <Button className={styles['back-button']} aria-label={t('BACK')} onClick={onBack ?? onVideos}>
                            <Icon className={styles['back-icon']} name={'chevron-back'} />
                        </Button>
                        <div className={styles['title']} title={heading}>{heading}</div>
                        {
                            loadingCount > 0 ?
                                <div className={styles['loading-text']}>{loadingLabel}</div>
                                :
                                null
                        }
                    </div>
                    :
                    null
            }
            {
                groups.length > 1 ?
                    isTouch ?
                        <SegmentedControl
                            className={styles['addons']}
                            options={options}
                            value={effectiveSelectedAddon}
                            ariaLabel={t('STREAMS')}
                            size={'large'}
                            onSelect={setSelectedAddon}
                        />
                        :
                        <MultiselectMenu
                            className={styles['addons']}
                            options={options}
                            value={effectiveSelectedAddon}
                            portal={true}
                            onSelect={setSelectedAddon}
                        />
                    :
                    null
            }
            {
                qualities.length > 1 ?
                    <SegmentedControl
                        className={styles['qualities']}
                        options={qualityOptions}
                        value={quality}
                        ariaLabel={t('STREAMS')}
                        stretch={true}
                        onSelect={setSelectedQuality}
                    />
                    :
                    null
            }
            <OfflineNotice />
            <LoadingLine active={loadingCount > 0} label={loadingLabel} />
        </React.Fragment>
    );

    return (
        <Panel className={styles['streams']} ariaLabel={t('STREAMS')} header={header} resetKey={`${effectiveSelectedAddon} ${quality}`}>
            {
                total === 0 && loadingCount === 0 ?
                    <EmptyStreams hasAddons={hasAddons} failed={failed} video={video} type={type} onEpisodeSearch={onEpisodeSearch} onRetry={onRetry} />
                    :
                    total === 0 ?
                        <Placeholder variant={'streams'} />
                        :
                        <div ref={groupsRef} className={styles['groups']}>
                            <ReadyStreams
                                groups={visibleGroups}
                                showAddonName={effectiveSelectedAddon === ALL_ADDONS_KEY}
                                playerType={profile.settings.playerType}
                                video={video}
                                canMarkWatched={canMarkWatched}
                                film={film}
                                scales={scales}
                                playing={playing}
                                onPick={onPick}
                            />
                            <InstallAddons video={video} />
                        </div>
            }
        </Panel>
    );
};

export default Streams;
