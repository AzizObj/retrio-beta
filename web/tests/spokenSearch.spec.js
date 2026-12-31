// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const { parseLines } = loadSource('src/common/SubtitleSync/loadCues.ts');
const { findSpoken, fold } = loadSource('src/common/SubtitleSync/spokenSearch.ts');

const toTime = (seconds) => `00:${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')},000`;
// Each line is [start, end, text], in seconds.
const subtitle = (lines) => lines.map(([start, end, text], index) => `${index + 1}\n${toTime(start)} --> ${toTime(end)}\n${text}\n`).join('\n');
const find = (lines, words) => findSpoken(parseLines(subtitle(lines)), words);
const starts = (lines, words) => find(lines, words).map(({ start }) => start);

const FILM = [
    [10, 12, 'I never said that.'],
    [13, 15, '<i>You can\'t handle</i>'],
    [15, 17, 'the truth!'],
    [40, 42, '[door slams]'],
    [60, 62, 'Tell me the TRUTH, Daniel.'],
    [90, 92, 'Un café, s\'il vous plaît.'],
];

describe('the words of a subtitle', () => {
    it('are read without what the file writes around them', () => {
        expect(parseLines(subtitle([[1, 2, '<i>Hello</i> {\\an8}there']]))).toEqual([{ start: 1, end: 2, text: 'Hello there' }]);
        expect(parseLines('[Events]\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,First\\NSecond')).toEqual([{ start: 1, end: 3, text: 'First Second' }]);
    });

    it('leave out what nobody says', () => {
        expect(parseLines(subtitle(FILM)).map(({ text }) => text)).not.toContain('[door slams]');
    });
});

describe('finding where something was said', () => {
    it('finds every place, in the order of the video', () => {
        expect(starts(FILM, 'truth')).toEqual([15, 60]);
    });

    it('does not mind capitals, commas or accents', () => {
        expect(starts(FILM, 'the truth daniel')).toEqual([60]);
        expect(starts(FILM, 'CAFE')).toEqual([90]);
        expect(starts(FILM, 's\'il vous plait')).toEqual([90]);
    });

    it('finds a part of a word, like the search of a page', () => {
        expect(starts(FILM, 'hand')).toEqual([13]);
    });

    it('finds a sentence that goes on in the next line, once', () => {
        const [hit, ...others] = find(FILM, 'handle the truth');
        expect(hit).toEqual({ start: 13, end: 17, text: 'You can\'t handle the truth!' });
        expect(others).toEqual([]);
    });

    it('does not join lines that are far from each other', () => {
        expect(starts([[1, 2, 'I will be'], [30, 32, 'back soon']], 'be back')).toEqual([]);
        expect(starts([[1, 2, 'I will be'], [3, 4, 'back soon']], 'be back')).toEqual([1]);
    });

    it('finds nothing for a letter or for nothing', () => {
        expect(find(FILM, '')).toEqual([]);
        expect(find(FILM, ' t ')).toEqual([]);
        expect(find(FILM, '?!')).toEqual([]);
        expect(find(FILM, 'spaceship')).toEqual([]);
    });

    it('reads Arabic the way people type it', () => {
        const arabic = [[5, 7, 'أَيْنَ الكِتَابُ؟'], [20, 22, 'إلى المدرسة'], [30, 32, 'مستشفى']];
        expect(starts(arabic, 'اين الكتاب')).toEqual([5]);
        expect(starts(arabic, 'كتاب')).toEqual([5]);
        expect(starts(arabic, 'الي المدرسه')).toEqual([20]);
        expect(starts(arabic, 'مستشفي')).toEqual([30]);
    });

    it('folds what is typed and what is said the same way', () => {
        expect(fold('  Qu\'est-ce   que  C\'EST ? ')).toBe('qu est ce que c est');
        expect(fold('مـــرحبًا')).toBe(fold('مرحبا'));
    });
});

describe('a subtitle that is written in its own way', () => {
    const texts = (lines) => parseLines(subtitle(lines)).map(({ text }) => text);

    it('keeps a word whole when a style stands inside it', () => {
        expect(texts([[1, 2, '<i>un</i>believable'], [3, 4, '{\\k20}Kon{\\k20}nichi{\\k20}wa'], [5, 6, '<b>Hello</b>!']])).toEqual(['unbelievable', 'Konnichiwa', 'Hello!']);
        expect(starts([[1, 2, '<i>un</i>believable']], 'unbelievable')).toEqual([1]);
    });

    it('breaks a line where the file breaks it', () => {
        expect(texts([[1, 2, 'One\\NTwo'], [3, 4, 'One<br>Two'], [5, 6, 'One<BR />Two']])).toEqual(['One Two', 'One Two', 'One Two']);
    });

    it('reads the letters that a file writes by their names', () => {
        expect(texts([[1, 2, 'I&#39;m here &amp; you&apos;re not'], [3, 4, 'Tom&nbsp;&lt;3&gt; &#x41;&quot;'], [5, 6, 'R&D &unknown; &#0;']])).toEqual(['I\'m here & you\'re not', 'Tom <3> A"', 'R&D &unknown; &#0;']);
        expect(starts([[1, 2, 'I&#39;m here']], 'i\'m here')).toEqual([1]);
    });

    it('has no line for a break alone', () => {
        const ass = 'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,\\N\nDialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,Hello';
        expect(parseLines(ass).map(({ text }) => text)).toEqual(['Hello']);
    });

    it('is read at once however many times a line opens what it never closes', () => {
        const before = Date.now();
        for (const opening of ['{', '<', '[', '(']) {
            parseLines(subtitle([[1, 2, `Hello ${opening.repeat(200000)}`]]));
        }
        expect(Date.now() - before).toBeLessThan(2000);
    });
});

describe('the letters of other languages', () => {
    it('are the same Turkish I with its dot and without it', () => {
        expect(fold('IŞIK')).toBe(fold('ışık'));
        expect(fold('Işık')).toBe(fold('ışık'));
        expect(fold('İSTANBUL')).toBe(fold('istanbul'));
    });

    it('are the same Greek S in a word and at its end', () => {
        expect(fold('ΦΩΣ')).toBe(fold('φως'));
        expect(fold('κόσμος').includes(fold('ΚΟΣ'))).toBe(true);
    });

    it('keep the Russian and Ukrainian letters that are not an accent', () => {
        expect(fold('мой')).not.toBe(fold('мои'));
        expect(fold('Її')).not.toBe(fold('Іі'));
        // But the two ways of writing the same word are one.
        expect(fold('ещё')).toBe(fold('еще'));
    });

    it('keep a word whole where a mark is part of it', () => {
        expect(fold('がっこう')).not.toContain(' ');
        expect(fold('สวัสดี')).not.toContain(' ');
        expect(fold('नमस्ते')).not.toContain(' ');
        expect(fold('がっこう')).not.toBe(fold('かっこう'));
    });

    it('are read without the rarer marks of Arabic too', () => {
        expect(fold('ٱلرَّحْمَٰنِ')).toBe(fold('الرحمن'));
        expect(fold('قَالَ\u06D6 رَبِّ')).toBe(fold('قال رب'));
    });
});

describe('a sentence over two lines that are shown together', () => {
    it('ends with the one that ends last', () => {
        const lines = [{ start: 1, end: 10, text: 'You cannot handle' }, { start: 2, end: 4, text: 'the truth' }];
        expect(findSpoken(lines, 'handle the truth')).toEqual([{ start: 1, end: 10, text: 'You cannot handle the truth' }]);
    });
});
