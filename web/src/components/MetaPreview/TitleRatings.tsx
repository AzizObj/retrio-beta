// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Button from 'stremio/components/Button';
import { FRESH, useRatings, useShownRatings, type Kind } from 'stremio/common/Ratings';
import ImdbScore from './ImdbScore';
import styles from './Facts.less';

type Props = {
    imdbId: string | null,
    kind: Kind | null,
    title: string,
    // Whether the add-on of the title did not tell the score of IMDb. Most don't.
    lacksImdb?: boolean,
    // On the page of an episode the scores are of the whole series, and their names say so.
    ofSeries?: boolean,
};

// The marks are drawn here, in the colors that people know them by, as the IMDb one is.
const LetterboxdMark = () => (
    <svg className={classNames(styles['mark'], styles['dots'])} viewBox={'0 0 30 12'} aria-hidden={'true'}>
        <circle cx={5.6} cy={6} r={5.4} fill={'#ff8000'} />
        <circle cx={24.4} cy={6} r={5.4} fill={'#40bcf4'} />
        <circle cx={15} cy={6} r={5.4} fill={'#00e054'} />
    </svg>
);

const TomatoMark = ({ fresh }: { fresh: boolean }) => fresh ? (
    <svg className={styles['mark']} viewBox={'0 0 24 24'} aria-hidden={'true'}>
        <circle cx={12} cy={13.6} r={8.6} fill={'#fa320a'} />
        <path d={'M12 6.6C10.4 3.6 7.4 3.4 5.8 4.6 8 5 9.4 5.9 10.2 7.2 8.4 7 6.8 7.6 6 8.8 8.4 8.6 10.6 9 12 10.2 13.4 9 15.6 8.6 18 8.8 17.2 7.6 15.6 7 13.8 7.2 14.4 6 15.6 5.2 17.4 4.8 15.4 3.8 13 4.6 12 6.6Z'} fill={'#00912d'} />
    </svg>
) : (
    <svg className={styles['mark']} viewBox={'0 0 24 24'} aria-hidden={'true'}>
        <path d={'M12 2.6 13.6 7.4 17.8 4.2 16.6 9.2 21.6 9 17.8 12.4 22 15.6 16.8 16 18.6 20.8 13.8 18.4 12 22.4 10.2 18.4 5.4 20.8 7.2 16 2 15.6 6.2 12.4 2.4 9 7.4 9.2 6.2 4.2 10.4 7.4Z'} fill={'#0ac855'} />
    </svg>
);

const TraktMark = () => (
    <svg className={styles['mark']} viewBox={'0 0 24 24'} aria-hidden={'true'}>
        <circle cx={12} cy={12} r={10.6} fill={'#ed1c24'} />
        <circle cx={12} cy={12} r={6.8} fill={'none'} stroke={'#ffffff'} strokeWidth={1.6} />
        <path d={'M8.9 12.1 11.1 14.3 15.4 9.8'} fill={'none'} stroke={'#ffffff'} strokeWidth={1.9} strokeLinecap={'round'} strokeLinejoin={'round'} />
    </svg>
);

// In this order: IMDb, Rotten Tomatoes, Letterboxd, then Trakt.
const TitleRatings = ({ imdbId, kind, title, lacksImdb = false, ofSeries = false }: Props) => {
    const { t } = useTranslation();
    const name = (rating: string) => ofSeries ? t('RATINGS_OF_SERIES', { rating }) : rating;
    const shown = useShownRatings();
    // Nobody is asked for scores that the person switched off.
    const ratings = useRatings(lacksImdb || shown.length > 0 ? imdbId : null, kind);
    if (ratings === null) return null;

    const imdb = lacksImdb ? ratings.imdb : null;
    const tomatoes = shown.includes('tomatoes') ? ratings.tomatoes : null;
    const letterboxd = shown.includes('letterboxd') ? ratings.letterboxd : null;
    const trakt = shown.includes('trakt') ? ratings.trakt : null;
    const stars = letterboxd?.stars.toFixed(1);

    return (
        <React.Fragment>
            {imdb !== null ? <ImdbScore rating={imdb.rating} href={imdb.url} ofSeries={ofSeries} /> : null}
            {
                tomatoes !== null ?
                    // Rotten Tomatoes has no address by IMDb number, so without its link it opens its search for the title.
                    <Button
                        className={styles['score']}
                        title={name(t('RATINGS_TOMATOES', { percent: tomatoes.percent }))}
                        href={tomatoes.url ?? `https://www.rottentomatoes.com/search?search=${encodeURIComponent(title)}`}
                        target={'_blank'}
                    >
                        <div className={styles['rating']}>{tomatoes.percent}%</div>
                        <TomatoMark fresh={tomatoes.percent >= FRESH} />
                    </Button>
                    :
                    null
            }
            {
                letterboxd !== null ?
                    <Button className={styles['score']} title={name(t('RATINGS_LETTERBOXD', { stars }))} href={letterboxd.url} target={'_blank'}>
                        <div className={styles['rating']}>{stars}</div>
                        <LetterboxdMark />
                    </Button>
                    :
                    null
            }
            {
                trakt !== null ?
                    <Button className={styles['score']} title={name(t('RATINGS_TRAKT', { percent: trakt.percent }))} href={trakt.url} target={'_blank'}>
                        <div className={styles['rating']}>{trakt.percent}%</div>
                        <TraktMark />
                    </Button>
                    :
                    null
            }
        </React.Fragment>
    );
};

export default TitleRatings;
