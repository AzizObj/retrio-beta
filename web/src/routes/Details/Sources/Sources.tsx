// Copyright (C) 2026 The Noir Authors

import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import MultiselectMenu from 'stremio/components/MultiselectMenu';
import { useProfile } from 'stremio/common';
import type { DownloadedFilm } from 'stremio/common/Downloads';
import useStreamingServer from 'stremio/common/useStreamingServer';
import Placeholder from '../Placeholder';
import DoubtfulSources from '../Streams/DoubtfulSources';
import EmptyStreams from '../Streams/EmptyStreams';
import InstallAddons from '../Streams/InstallAddons';
import LoadingLine from '../Streams/LoadingLine';
import { isBroken, useBrokenSources } from '../Streams/brokenSources';
import OfflineNotice from '../Streams/OfflineNotice';
import useStreamsByAddon from '../Streams/useStreamsByAddon';
import type { Scales } from '../Streams/weigh';
import { getSources, splitSources, type Source } from './getSources';
import SourceRow from './SourceRow';
import useBorrowedFocus from './useBorrowedFocus';
import useSmoothHeight from './useSmoothHeight';
import styles from './Sources.less';

type Props = {
    streams: MetaDetails['streams'],
    // The one behind the main button. Null when the button goes on with the saved link of the last time.
    playing: Stream | null,
    // The title itself is still on its way, so no addon was asked yet.
    waiting: boolean,
    video: Video | null,
    type: string,
    canMarkWatched: boolean,
    // What a download is remembered by.
    film: DownloadedFilm | null,
    // What each source is worth for the episode.
    scales: Scales,
    // Somebody took this one by hand.
    onPick: (stream: Stream) => void,
    // Somebody asked for the list, so it can go away again. Without it the list is there because nothing plays.
    onClose?: () => void,
    onEpisodeSearch: (season: number, episode: number) => void,
    onRetry: () => void,
};

const ALL_ADDONS = 'ALL';

// All the sources in the corner of the picture, for whoever wants another one than the main button plays.
const Sources = ({ streams, playing, waiting, video, type, canMarkWatched, film, scales, onPick, onClose, onEpisodeSearch, onRetry }: Props) => {
    const { t } = useTranslation();
    const { settings } = useProfile();
    const streamingServer = useStreamingServer();
    useBrokenSources();
    const { groups, loadingCount, total, hasAddons, failed } = useStreamsByAddon(streams);
    const searching = waiting || loadingCount > 0;

    const cardRef = useRef<HTMLElement>(null);
    const changeSmoothly = useSmoothHeight(cardRef);
    useBorrowedFocus(cardRef, onClose !== undefined, styles['playing']);
    const [selectedAddon, setSelectedAddon] = useState(ALL_ADDONS);
    const addon = groups.some(({ addon }) => addon.transportUrl === selectedAddon) ? selectedAddon : ALL_ADDONS;
    const addons = useMemo(() => [
        { value: ALL_ADDONS, label: t('ALL_ADDONS'), count: total },
        ...groups.map(({ addon, name, streams }) => ({ value: addon.transportUrl, label: name, count: streams.length })),
    ], [groups, total, t]);

    const { main, doubtful } = useMemo(() => {
        const getGrade = (stream: Stream) => scales.getWorth(stream).grade;
        // An add-on that has nothing else shows what it has.
        const sources = getSources(groups, playing, getGrade).filter(({ addonUrl }) => addon === ALL_ADDONS || addonUrl === addon);
        return splitSources(sources, playing, getGrade);
    }, [groups, playing, scales, addon]);

    const renderSource = (source: Source) => (
        <SourceRow
            key={source.id}
            className={classNames(styles['source'], { [styles['playing']]: source.stream === playing })}
            stream={source.stream}
            broken={isBroken(source.stream)}
            note={scales.getWorth(source.stream).note}
            playerType={settings.playerType}
            streamingServer={streamingServer}
            addonName={source.addonName}
            addonUrl={source.addonUrl}
            videoId={video?.id}
            videoReleased={video?.released}
            canMarkWatched={canMarkWatched}
            film={film}
            onPlay={onPick}
        />
    );

    return (
        <section ref={cardRef} className={styles['sources']} aria-label={t('STREAMS')}>
            <OfflineNotice />
            {
                groups.length > 1 ?
                    <MultiselectMenu
                        className={styles['addons']}
                        options={addons}
                        value={addon}
                        portal={true}
                        onSelect={(value: string) => changeSmoothly(() => setSelectedAddon(value))}
                    />
                    :
                    null
            }
            <div key={addon} className={styles['list']}>
                {main.map(renderSource)}
                <DoubtfulSources count={doubtful.length} onChange={changeSmoothly}>{doubtful.map(renderSource)}</DoubtfulSources>
                {total === 0 && searching ? <Placeholder variant={'sources'} /> : null}
                {total === 0 && !searching ? <EmptyStreams hasAddons={hasAddons} failed={failed} video={video} type={type} onEpisodeSearch={onEpisodeSearch} onRetry={onRetry} /> : null}
                {total > 0 ? <InstallAddons video={video} /> : null}
            </div>
            <LoadingLine className={styles['loading']} active={searching} label={t('DETAILS_LOOKING_FOR_SOURCES')} />
            {
                onClose !== undefined ?
                    <Button className={styles['more']} onClick={onClose}>
                        {t('SHOW_LESS')}
                        <Icon className={styles['arrow']} name={'chevron-down'} />
                    </Button>
                    :
                    null
            }
        </section>
    );
};

export default Sources;
