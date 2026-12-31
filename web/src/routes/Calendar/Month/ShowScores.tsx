// Copyright (C) 2026 The Noir Authors

import React, { useMemo } from 'react';
import useMetaLinks from 'stremio/common/useMetaLinks';
import toPreview from 'stremio/components/LibItem/toPreview';
import { Scores } from 'stremio/components/MetaPreview';
import { useTitle } from 'stremio/components/TitleWindow';
import { getShowId } from '../showNames';
import styles from './Month.less';

const NO_LINKS = { metaDetailsVideos: null, metaDetailsStreams: null, player: null, externalPlayer: null };
const NO_HINTS = { defaultVideoId: null, featuredVideoId: null, hasScheduledVideos: false };

type Props = {
    episode: CalendarContentItem,
};

// The address of an episode is ".../detail/<type>/<show>/<episode>", and the calendar has the id of the show nowhere else.
// The calendar knows an episode and the name of its show, so the add-ons are asked for the score of the show.
const ShowScores = ({ episode }: Props) => {
    const { name, poster = '' } = episode;
    const id = getShowId(episode);
    const show = useTitle(useMemo(() => toPreview({ _id: id, name, type: 'series', poster, posterShape: 'poster', behaviorHints: NO_HINTS, deepLinks: NO_LINKS }), [id, name, poster]));
    const { imdb } = useMetaLinks(show.links);

    return <Scores className={styles['scores']} imdb={imdb} id={id} title={name} type={'series'} ofSeries={true} />;
};

export default ShowScores;
