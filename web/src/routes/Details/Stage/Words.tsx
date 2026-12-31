// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import Button from 'stremio/components/Button';
import Logo from 'stremio/components/Logo';
import Scores from 'stremio/components/MetaPreview/Scores';
import { formatRuntime, formatSeasons, formatYears } from 'stremio/common/format';
import { useNameplate, useText } from 'stremio/common/Films';
import useMetaLinks from 'stremio/common/useMetaLinks';
import Description from '../Hero/Description';
import People from './People';
import styles from './Words.less';

type Props = {
    metaItem: MetaItemMetaDetails | null,
    video: Video | null,
};

const GENRES = 'Genres';

// All that is known of the title, in the free corner of its picture. The name takes the room that the other lines leave.
const Words = ({ metaItem, video }: Props) => {
    const { t } = useTranslation();
    const { groups, imdb } = useMetaLinks(metaItem?.links);
    const { name, logo } = useNameplate(metaItem);
    const text = useText(metaItem);

    if (metaItem === null) {
        return (
            <div className={styles['words']} role={'status'} aria-label={t('STREAM_LOADING')}>
                <div className={styles['title-place']}>
                    <div className={styles['title-block']} />
                </div>
                <div className={styles['facts-block']} />
                <div className={styles['text-block']} />
            </div>
        );
    }

    const years = formatYears(metaItem.releaseInfo, metaItem.released);
    const length = formatSeasons(metaItem.videos, t) ?? formatRuntime(metaItem.runtime, t);
    const genres = groups.find(({ category }) => category === GENRES)?.links ?? [];

    return (
        <div key={metaItem.id} className={styles['words']}>
            <div className={styles['title-place']}>
                <Logo className={styles['title']} logo={logo} name={name} />
            </div>
            <div className={styles['line']}>
                <div className={styles['facts']}>
                    {years !== null ? <span className={styles['years']}>{years}</span> : null}
                    {length ? <span>{length}</span> : null}
                    {
                        genres.length > 0 ?
                            <span className={styles['genres']}>
                                {
                                    genres.map(({ label, href, target }, index) => (
                                        <React.Fragment key={index}>
                                            {index > 0 ? t('LIST_COMMA') : null}
                                            <Button className={styles['genre']} href={href} target={target}>{t(label)}</Button>
                                        </React.Fragment>
                                    ))
                                }
                            </span>
                            :
                            null
                    }
                </div>
                <Scores className={styles['scores']} imdb={imdb} id={metaItem.id} title={metaItem.name} type={metaItem.type} ofSeries={typeof video?.season === 'number'} />
            </div>
            <Description className={styles['description']} text={video?.overview || text} />
            <People groups={groups.filter(({ category }) => category !== GENRES)} />
        </div>
    );
};

export default Words;
