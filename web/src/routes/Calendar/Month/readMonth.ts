// Copyright (C) 2026 The Noir Authors

export type DayOfMonth = {
    day: number,
    items: CalendarContentItem[],
    isToday: boolean,
    isPast: boolean,
};

type Moment = { year: number, month: number };

const WEEK = 7;
const NOTHING: CalendarContentItem[] = [];

const isBefore = (one: Moment, other: Moment) => one.year < other.year || one.year === other.year && one.month < other.month;

export const getDays = ({ items, monthInfo, selected }: Pick<Calendar, 'items' | 'monthInfo' | 'selected'>, now: Moment): DayOfMonth[] => {
    const { today, days } = monthInfo;
    const isPastMonth = today === null && selected !== null && isBefore(selected, now);

    return Array.from({ length: days }, (_, index) => {
        const day = index + 1;
        return {
            day,
            items: items.find(({ date }) => date.day === day)?.items ?? NOTHING,
            isToday: day === today,
            isPast: today !== null ? day < today : isPastMonth,
        };
    });
};

// The days in rows that start on Monday. "from" is the place of the first one in its row.
export const getWeeks = (days: DayOfMonth[], firstWeekday: number): { from: number, days: DayOfMonth[] }[] => {
    const first = WEEK - firstWeekday;
    const weeks = days.length > 0 ? [{ from: firstWeekday, days: days.slice(0, first) }] : [];
    for (let start = first; start < days.length; start += WEEK) {
        weeks.push({ from: 0, days: days.slice(start, start + WEEK) });
    }
    return weeks;
};

// The page opens on today, or on the next day that has an episode. After the last one, that one.
export const getFirstDay = (days: DayOfMonth[]): DayOfMonth | null => {
    const lit = days.filter(({ items }) => items.length > 0);
    return lit.find(({ isPast }) => !isPast) ?? lit[lit.length - 1] ?? null;
};

// One show has its picture, even when two add-ons know it under ids of their own, and two have a half each. More of them do not fit, so the day says how many episodes there are.
export const readDay = (items: CalendarContentItem[]): { shows: CalendarContentItem[], hasNames: boolean, count: number | null } => {
    const shows = items.filter(({ id, name }, index) => items.findIndex((other) => other.id === id || other.name === name) === index);
    if (shows.length > 2) return { shows: shows.slice(0, 1), hasNames: false, count: items.length };
    return { shows, hasNames: true, count: items.length > shows.length ? items.length : null };
};
