// Copyright (C) 2026 The Noir Authors

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getOwnEpisodeName } from 'stremio/common/format';
import useCutText from 'stremio/common/useCutText';
import Button from 'stremio/components/Button';
import TitleWindow from 'stremio/components/TitleWindow';
import Episodes from './Episodes';
import ShowScores from './ShowScores';
import { useNamesOf } from '../showNames';
import useOpen from './useOpen';
import styles from './Month.less';

type Props = {
    date: string,
    items: CalendarContentItem[],
    hideSpoilers: boolean,
};

// The chosen day fills the side of the page: one episode with its show, or all of them in a list.
const DayWindow = ({ date, items, hideSpoilers }: Props) => {
    const { t } = useTranslation();
    const open = useOpen();
    const [pointed, setPointed] = useState(items[0]);
    const item = items.includes(pointed) ? pointed : items[0];
    const name = useNamesOf(items)[items.indexOf(item)];
    const { season, episode, background, thumbnail, poster, deepLinks: { metaDetailsStreams } } = item;
    const cutName = useCutText<HTMLHeadingElement>(items.length === 1 ? name : null);
    const hasNumber = typeof season === 'number' && typeof episode === 'number';
    const episodeName = hideSpoilers && hasNumber ? t('CALENDAR_EPISODE', { episode }) : getOwnEpisodeName(item);

    return (
        <TitleWindow className={styles['window']} background={background || (hideSpoilers ? null : thumbnail)} poster={poster}>
            <div className={styles['date']}>{date}</div>
            {
                items.length > 1 ?
                    <Episodes items={items} onPoint={(index) => setPointed(items[index])} />
                    :
                    <React.Fragment>
                        <h2 ref={cutName} className={styles['title']} dir={'auto'} title={name}>{name}</h2>
                        <p className={styles['which']}>
                            {hasNumber ? <span>{t('DETAILS_SEASON_EPISODE', { season, episode })}</span> : null}
                            {episodeName !== null ? <span dir={'auto'}>{episodeName}</span> : null}
                        </p>
                        <ShowScores episode={item} />
                        <div className={styles['keys']}>
                            <Button className={styles['main']} {...open(metaDetailsStreams)}>{t('CALENDAR_OPEN_EPISODE')}</Button>
                            {/* The page of the show is the one of the episode without its last part. */}
                            <Button className={styles['key']} {...open(metaDetailsStreams.slice(0, metaDetailsStreams.lastIndexOf('/')))}>{t('DETAILS_ALL_EPISODES')}</Button>
                        </div>
                    </React.Fragment>
            }
        </TitleWindow>
    );
};

export default DayWindow;
