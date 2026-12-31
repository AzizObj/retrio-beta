// Copyright (C) 2017-2024 Smart code 203358507

import React, { useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { useMediaQuery, useProfile, withCoreSuspender } from 'stremio/common';
import screenSizes from 'stremio/common/screen-sizes.less';
import { MainNavBars, BottomSheet } from 'stremio/components';
import Moment from 'stremio/components/Moment';
import Month from './Month';
import Selector from './Selector';
import Table from './Table';
import List from './List';
import Details from './Details';
import useCalendar from './useCalendar';
import useCalendarDate from './useCalendarDate';
import useCalendarProblem from './useCalendarProblem';
import styles from './Calendar.less';
import classNames from 'classnames';

const Calendar = () => {
    const { year, month } = useParams();
    const urlParams = React.useMemo(() => ({
        year,
        month
    }), [year, month]);
    const [calendar, reload] = useCalendar(urlParams);
    const problem = useCalendarProblem(calendar, reload);
    const profile = useProfile();
    const isMobile = useMediaQuery(`(max-width: ${screenSizes.xxsmall})`);

    return (
        <MainNavBars className={styles['calendar']} route={'calendar'}>
            {isMobile ? <SmallCalendar calendar={calendar} problem={problem} profile={profile} /> : <Month calendar={calendar} problem={problem} profile={profile} />}
        </MainNavBars>
    );
};

// On a phone the month stands over a list of its days.
const SmallCalendar = ({ calendar, problem, profile }: React.ComponentProps<typeof Month>) => {
    const { toDayMonth } = useCalendarDate(profile);

    const [selected, setSelected] = useState<CalendarDate | null>(null);
    const detailsInSheet = useMediaQuery(`(max-width: ${screenSizes.small}) and (orientation: portrait), (max-width: ${screenSizes.xsmall}) and (orientation: landscape)`);

    const detailsTitle = useMemo(() => toDayMonth(selected), [selected, toDayMonth]);

    const loading = calendar.metaItems.some(({ type }) => type === 'Loading');

    const onDetailsClose = () => {
        setSelected(null);
    };

    return (
        <div className={classNames(styles['content'], 'animation-fade-in')}>
            <div className={styles['main']}>
                <Selector
                    selected={calendar.selected}
                    selectable={calendar.selectable}
                    profile={profile}
                />
                {
                    problem !== null ?
                        <Moment {...problem} />
                        :
                        <Table
                            items={calendar.items}
                            selected={selected}
                            monthInfo={calendar.monthInfo}
                            onChange={setSelected}
                        />
                }
            </div>
            <List
                items={calendar.items}
                loading={loading}
                selected={selected}
                monthInfo={calendar.monthInfo}
                profile={profile}
                onChange={setSelected}
            />
            <BottomSheet title={detailsTitle} show={detailsInSheet && !!selected} onCloseRequest={onDetailsClose}>
                <Details
                    selected={selected}
                    items={calendar.items}
                    hideSpoilers={profile.settings.hideSpoilers}
                />
            </BottomSheet>
        </div>
    );
};

const CalendarFallback = () => (
    <MainNavBars className={styles['calendar']} route={'calendar'} />
);

export default withCoreSuspender(Calendar, CalendarFallback);
