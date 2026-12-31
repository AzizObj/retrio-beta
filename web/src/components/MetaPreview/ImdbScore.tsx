// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import styles from './Facts.less';

type Props = {
    rating: string,
    href?: string,
    // On the page of an episode the score is of the whole series, and its name says so.
    ofSeries: boolean,
};

const ImdbScore = ({ rating, href, ofSeries }: Props) => {
    const { t } = useTranslation();
    const name = `IMDb: ${rating}`;

    return (
        <Button className={styles['imdb']} title={ofSeries ? t('RATINGS_OF_SERIES', { rating: name }) : name} href={href} target={'_blank'}>
            <div className={styles['rating']}>{rating}</div>
            <Icon className={styles['icon']} name={'imdb'} />
        </Button>
    );
};

export default ImdbScore;
