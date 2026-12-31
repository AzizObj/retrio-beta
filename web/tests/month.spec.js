// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect */

const loadSource = require('./loadSource');
const { getDays, getFirstDay, getWeeks, readDay } = loadSource('src/routes/Calendar/Month/readMonth.ts');

const episode = (id, number = 1) => ({ id, name: `Show ${id}`, season: 1, episode: number });
const month = ({ days = 31, today = null, lit = [], selected = { year: 2026, month: 12, day: 1 } }) => ({
    monthInfo: { days, today, firstWeekday: 1 },
    selected,
    items: Array.from({ length: days }, (_, index) => ({ date: { day: index + 1 }, items: lit.includes(index + 1) ? [episode('a')] : [] })),
});
const NOW = { year: 2026, month: 12 };

describe('the days of a month', () => {
    it('are there before the episodes come', () => {
        const days = getDays({ ...month({ days: 30, today: 3 }), items: [] }, NOW);
        expect(days).toHaveLength(30);
        expect(days.filter(({ isPast }) => isPast)).toHaveLength(2);
        expect(days[2].isToday).toBe(true);
    });

    it('are all over in a month before this one, and none in a later one', () => {
        const past = (selected) => getDays(month({ days: 28, selected }), NOW).filter(({ isPast }) => isPast).length;
        expect(past({ year: 2026, month: 11, day: 1 })).toBe(28);
        expect(past({ year: 2027, month: 1, day: 1 })).toBe(0);
        expect(past({ year: 2025, month: 12, day: 1 })).toBe(28);
    });

    it('stand in weeks that start on Monday', () => {
        const shape = (days, firstWeekday) => getWeeks(getDays(month({ days }), NOW), firstWeekday).map(({ from, days }) => [from, days.length]);
        expect(shape(31, 1)).toEqual([[1, 6], [0, 7], [0, 7], [0, 7], [0, 4]]);
        expect(shape(28, 0)).toEqual([[0, 7], [0, 7], [0, 7], [0, 7]]);
        expect(shape(31, 6)).toEqual([[6, 1], [0, 7], [0, 7], [0, 7], [0, 7], [0, 2]]);
    });

    it('open on today, or on the next one with an episode, or on the last one', () => {
        const first = (options) => getFirstDay(getDays(month(options), NOW))?.day ?? null;
        expect(first({ today: 10, lit: [3, 10, 12] })).toBe(10);
        expect(first({ today: 9, lit: [3, 12] })).toBe(12);
        expect(first({ today: 20, lit: [3, 12] })).toBe(12);
        expect(first({ today: 20 })).toBe(null);
    });
});

describe('a day', () => {
    it('has the picture and the name of a show once', () => {
        expect(readDay([episode('a')])).toMatchObject({ hasNames: true, count: null });
        const two = readDay([episode('a', 1), episode('a', 2)]);
        expect(two.shows).toHaveLength(1);
        expect(two).toMatchObject({ hasNames: true, count: 2 });
    });

    it('knows a show that two add-ons have under ids of their own', () => {
        const same = readDay([episode('a'), { ...episode('b'), name: 'Show a' }]);
        expect(same.shows).toHaveLength(1);
        expect(same).toMatchObject({ hasNames: true, count: 2 });
    });

    it('has a half for each of two shows, and only a number for more', () => {
        const pair = readDay([episode('a'), episode('b')]);
        expect(pair.shows.map(({ name }) => name)).toEqual(['Show a', 'Show b']);
        expect(pair).toMatchObject({ hasNames: true, count: null });
        const many = readDay([episode('a'), episode('b'), episode('c'), episode('c', 2)]);
        expect(many.shows).toHaveLength(1);
        expect(many).toMatchObject({ hasNames: false, count: 4 });
    });
});
