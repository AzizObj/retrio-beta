// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import BottomSheet from 'stremio/components/BottomSheet';
import Button from 'stremio/components/Button';
import Moment from 'stremio/components/Moment';
import useMediaQuery from 'stremio/common/useMediaQuery';
import screenSizes from 'stremio/common/screen-sizes.less';
import useCalendarDate from '../useCalendarDate';
import type useCalendarProblem from '../useCalendarProblem';
import Day from './Day';
import DayWindow from './DayWindow';
import Episodes from './Episodes';
import { getDays, getFirstDay, getWeeks } from './readMonth';
import styles from './Month.less';

const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

type Props = {
    calendar: Calendar,
    problem: ReturnType<typeof useCalendarProblem>,
    profile: Profile,
};

const getNow = () => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
};

// The month is a wall: a day with an episode is lit by its picture, and the chosen one fills the side of the page.
const Month = ({ calendar, problem, profile }: Props) => {
    const { t } = useTranslation();
    const { items, metaItems, monthInfo, selectable, selected } = calendar;
    const { hideSpoilers } = profile.settings;
    const { toMonth, toDayMonth } = useCalendarDate(profile);
    const withWindow = useMediaQuery(`(min-width: ${parseInt(screenSizes.xsmall) + 1}px)`);

    const month = selected !== null ? `${selected.year}/${selected.month}` : null;
    const days = useMemo(() => getDays({ items, monthInfo, selected }, getNow()), [items, monthInfo, selected]);
    const weeks = useMemo(() => getWeeks(days, monthInfo.firstWeekday), [days, monthInfo.firstWeekday]);

    // The day that the person went to in this month.
    const [gone, setGone] = useState<{ month: string | null, day: number } | null>(null);
    const [sheetOpen, setSheetOpen] = useState(false);
    const own = gone !== null && gone.month === month ? days.find(({ day, items }) => day === gone.day && items.length > 0) : undefined;
    const chosen = own ?? getFirstDay(days);

    const onChoose = useCallback((day: number) => {
        setGone({ month, day });
        setSheetOpen(!withWindow);
    }, [month, withWindow]);
    useEffect(() => setSheetOpen(false), [month, withWindow]);

    const toDate = (day: number) => selected !== null ? toDayMonth({ year: selected.year, month: selected.month, day }) : '';
    const dateOf = ({ day, isToday }: { day: number, isToday: boolean }) => isToday ? t('CALENDAR_TODAY', { date: toDate(day) }) : toDate(day);
    const isQuiet = chosen === null && !metaItems.some(({ type }) => type === 'Loading');

    return (
        <div className={classNames(styles['month-page'], { [styles['quiet']]: isQuiet, [styles['with-window']]: withWindow && !isQuiet })}>
            {
                withWindow && chosen !== null ?
                    <DayWindow date={dateOf(chosen)} items={chosen.items} hideSpoilers={hideSpoilers} />
                    :
                    null
            }
            <div className={styles['side']}>
                <header className={styles['head']}>
                    <h1 className={styles['month']}>
                        <span className={styles['name']}>{toMonth(selected, 'long')}</span>
                        <span className={styles['year']}>{selected?.year}</span>
                    </h1>
                    <Button className={styles['step']} href={selectable.prev.deepLinks.calendar}>
                        <Icon className={styles['icon']} name={'chevron-back'} />
                        {toMonth(selectable.prev, 'short')}
                    </Button>
                    <Button className={styles['step']} href={selectable.next.deepLinks.calendar}>
                        {toMonth(selectable.next, 'short')}
                        <Icon className={styles['icon']} name={'chevron-forward'} />
                    </Button>
                </header>
                {
                    isQuiet ?
                        <Moment
                            className={styles['nothing']}
                            face={require('stremio/components/Moment/art/resting.svg')}
                            title={t('CALENDAR_QUIET')}
                            text={t('CALENDAR_QUIET_TEXT')}
                            action={{ label: t('CALENDAR_FIND_SERIES'), href: '#/discover', isMain: true }}
                            {...problem}
                        />
                        :
                        <React.Fragment>
                            <div className={styles['names-of-days']} aria-hidden={true}>
                                {WEEK_DAYS.map((day) => <div key={day} className={styles['name-of-day']}>{t(day)}</div>)}
                            </div>
                            <div className={styles['wall']}>
                                <div className={classNames(styles['weeks'], { [styles['six']]: weeks.length > 5 })} style={{ '--weeks': weeks.length } as React.CSSProperties}>
                                    {weeks.map(({ from, days }) => (
                                        <div
                                            key={days[0].day}
                                            className={styles['week']}
                                            style={{ '--from': from, '--length': days.length, '--past': days.filter(({ isPast }) => isPast).length } as React.CSSProperties}
                                        >
                                            {days.map((day) => (
                                                <Day
                                                    key={day.day}
                                                    {...day}
                                                    chosen={day === chosen}
                                                    hideSpoilers={hideSpoilers}
                                                    label={toDate(day.day)}
                                                    onChoose={onChoose}
                                                />
                                            ))}
                                            <div className={styles['tape']}><div className={styles['played']} /></div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </React.Fragment>
                }
            </div>
            <BottomSheet title={chosen !== null ? dateOf(chosen) : ''} show={!withWindow && sheetOpen && chosen !== null} onCloseRequest={() => setSheetOpen(false)}>
                <Episodes items={chosen?.items ?? []} withPictures={true} />
            </BottomSheet>
        </div>
    );
};

export default Month;
