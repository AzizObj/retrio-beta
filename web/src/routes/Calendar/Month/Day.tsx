// Copyright (C) 2026 The Noir Authors

import React, { memo, useMemo } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import useCutText from 'stremio/common/useCutText';
import Button from 'stremio/components/Button';
import Picture from 'stremio/components/Picture';
import { useNamesOf } from '../showNames';
import { readDay, type DayOfMonth } from './readMonth';
import styles from './Month.less';

type Props = DayOfMonth & {
    chosen: boolean,
    hideSpoilers: boolean,
    label: string,
    onChoose: (day: number) => void,
};

// The name of the only show has two lines, and beside another it has one.
const Name = ({ name }: { name: string }) => {
    const ref = useCutText<HTMLSpanElement>(name);
    return <span ref={ref} className={styles['name']} dir={'auto'}>{name}</span>;
};

const Day = memo(({ day, items, isToday, isPast, chosen, hideSpoilers, label, onChoose }: Props) => {
    const { t } = useTranslation();
    const { shows, hasNames, count } = useMemo(() => readDay(items), [items]);
    const all = useNamesOf(shows);
    const names = hasNames ? all : [];
    const state = { [styles['past']]: isPast, [styles['today']]: isToday, [styles['chosen']]: chosen };
    const number = <span className={styles['number']}>{day}</span>;

    if (items.length === 0) {
        return <div className={classNames(styles['day'], state)}>{number}</div>;
    }

    const episodes = count !== null ? t('CALENDAR_EPISODES', { count }) : null;

    return (
        <Button
            className={classNames(styles['day'], styles['lit'], state)}
            activateOnSpace={true}
            aria-pressed={chosen}
            aria-label={[label, ...names, episodes].filter(Boolean).join(', ')}
            onClick={() => onChoose(day)}
        >
            <span className={styles['pictures']}>
                {shows.map(({ id, thumbnail, background, poster }) => (
                    <span key={id} className={styles['frame']}>
                        <Picture className={styles['picture']} sources={hideSpoilers ? [background, poster] : [thumbnail, background, poster]} />
                    </span>
                ))}
            </span>
            <span className={styles['shade']} />
            {number}
            <span className={classNames(styles['names'], { [styles['single']]: names.length === 1 })}>
                {names.map((name) => <Name key={name} name={name} />)}
                {episodes !== null ? names.length > 0 ? <span className={styles['count']}>{episodes}</span> : <Name name={episodes} /> : null}
            </span>
        </Button>
    );
});

Day.displayName = 'Day';

export default Day;
