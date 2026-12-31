// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import type { MetaLink } from 'stremio/common/useMetaLinks';
import { imdbIdOf, isImdbId, kindOf } from 'stremio/common/Ratings';
import ImdbScore from './ImdbScore';
import TitleRatings from './TitleRatings';
import styles from './Facts.less';

type Props = {
    className?: string,
    imdb: MetaLink | null,
    // Its own number tells who it is before its IMDb link is here.
    id?: string,
    title: string,
    type: string | null,
    // On the page of an episode the scores are of the whole series, and their names say so.
    ofSeries?: boolean,
};

// What people think of a title: IMDb first, then the scores that the person chose. The line keeps its place while they are on
// their way, and a title that nobody scores has none.
const Scores = ({ className, imdb, id, title, type, ofSeries = false }: Props) => {
    const kind = kindOf(type);
    const imdbId = imdb !== null ? imdbIdOf(imdb.href) : isImdbId(id) ? id : null;
    if (imdb === null && (imdbId === null || kind === null)) return null;

    return (
        // They open in the browser, where a gamepad cannot follow.
        <div className={classNames(className, styles['scores'])} data-gamepad-skip={'all'}>
            {imdb !== null ? <ImdbScore rating={imdb.label} href={imdb.href} ofSeries={ofSeries} /> : null}
            <TitleRatings imdbId={imdbId} kind={kind} title={title} lacksImdb={imdb === null} ofSeries={ofSeries} />
        </div>
    );
};

export default Scores;
