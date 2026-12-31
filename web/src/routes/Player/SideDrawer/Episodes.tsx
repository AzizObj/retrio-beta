// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { toPath } from 'stremio-router';
import { useCore } from 'stremio/core';
import { usePlatform } from 'stremio/common/Platform';
import useProfile from 'stremio/common/useProfile';
import useSeasons from 'stremio/common/useSeasons';
import { formatDate, formatRuntime } from 'stremio/common/format';
import { finishPlaces, usePlaces } from 'stremio/common/WatchProgress';
import SeasonPicker from 'stremio/components/SeasonPicker';
import VideoRow from 'stremio/components/Video';
import styles from './SideDrawer.less';

type Props = {
    titleId: string,
    videos: Video[],
    season: number,
    selected: string | undefined,
};

const Episodes = ({ titleId, videos: allVideos, season: initialSeason, selected }: Props) => {
    const { t, i18n } = useTranslation();
    const core = useCore();
    const profile = useProfile();
    const platform = usePlatform();
    const navigate = useNavigate();
    const [season, setSeason] = useState<number | null>(initialSeason);
    const listRef = useRef<HTMLDivElement>(null);
    const places = usePlaces(titleId);

    const { selectedSeason, videos, options } = useSeasons(allVideos, season, null);
    const seasonWatched = useMemo(() => videos.every((video) => video.watched), [videos]);

    const onSeasonSelect = useCallback((season: number) => {
        setSeason(season);
        listRef.current?.scrollTo({ top: 0 });
    }, []);

    const openEpisode = useCallback((href: string) => {
        navigate(toPath(href), { replace: !platform.isMobile });
    }, [navigate, platform.isMobile]);

    const onMarkVideoWatched = useCallback((video: Pick<Video, 'id' | 'released'>, watched: boolean) => {
        core.transport.dispatch({
            action: 'Player',
            args: {
                action: 'MarkVideoAsWatched',
                args: [video, watched],
            },
        });
        if (watched) finishPlaces(titleId, [video.id]);
    }, [core, titleId]);

    const onMarkSeasonWatched = useCallback((season: number, watched: boolean) => {
        core.transport.dispatch({
            action: 'Player',
            args: {
                action: 'MarkSeasonAsWatched',
                args: [season, watched],
            },
        });
        if (watched) finishPlaces(titleId, allVideos.filter((video) => video.season === season).map(({ id }) => id));
    }, [core, titleId, allVideos]);

    return (
        <React.Fragment>
            {
                options.length > 1 ?
                    <SeasonPicker
                        className={styles['seasons']}
                        options={options}
                        value={selectedSeason}
                        onSelect={onSeasonSelect}
                    />
                    :
                    null
            }
            <div ref={listRef} className={styles['rows']}>
                {
                    videos.map((video) => (
                        <VideoRow
                            key={video.id}
                            video={video}
                            releasedLabel={[formatRuntime(video.runtime ?? null, t), formatDate(video.released, i18n.language)].filter(Boolean).join(' · ') || null}
                            hideSpoilers={profile.settings.hideSpoilers}
                            openEpisode={openEpisode}
                            selected={video.id === selected}
                            note={video.id === selected ? t('NOW_PLAYING') : null}
                            seasonWatched={seasonWatched}
                            place={places[video.id]}
                            onMarkVideoWatched={onMarkVideoWatched}
                            onMarkSeasonWatched={onMarkSeasonWatched}
                        />
                    ))
                }
            </div>
        </React.Fragment>
    );
};

export default Episodes;
