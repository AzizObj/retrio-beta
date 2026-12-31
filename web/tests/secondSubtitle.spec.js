// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const { pickSecond, shownAt } = loadSource('src/routes/Player/secondSubtitle.ts');
const { parseLines } = loadSource('src/common/SubtitleSync/loadCues.ts');

const track = (id, lang, origin, more = {}) => ({ id, lang, origin, url: `https://subs.example/${id}.srt`, ...more });

describe('the second subtitle', () => {
    describe('which one', () => {
        const english = track('en-1', 'eng', 'OpenSubtitles');
        const tracks = [
            english,
            track('ar-1', 'ara', 'Subscene'),
            track('ar-2', 'ara', 'OpenSubtitles'),
            track('fr-1', 'fre', 'OpenSubtitles'),
        ];

        it('is of the wanted language, from the add-on of the main one when it has it', () => {
            expect(pickSecond(tracks, 'ara', english).id).toBe('ar-2');
        });

        it('is the first of the language when the add-on of the main one has none', () => {
            expect(pickSecond(tracks, 'ara', track('en-9', 'eng', 'Another')).id).toBe('ar-1');
        });

        it('is the first of the language when there is no main subtitle', () => {
            expect(pickSecond(tracks, 'ara', null).id).toBe('ar-1');
        });

        it('is none when the language has no subtitle', () => {
            expect(pickSecond(tracks, 'spa', english)).toBe(null);
        });

        it('is none in the language of the main one', () => {
            expect(pickSecond(tracks, 'eng', english)).toBe(null);
        });

        it('is never a subtitle without a file of its own', () => {
            const inside = [
                track('EMBEDDED_3', 'ara', undefined, { embedded: true, url: null }),
                track('ar-0', 'ara', 'Local', { url: '' }),
            ];
            expect(pickSecond(inside, 'ara', english)).toBe(null);
            expect(pickSecond([...inside, tracks[1]], 'ara', english).id).toBe('ar-1');
        });

        it('does not take two subtitles without an add-on as from the same one', () => {
            // The first one wins, and not the one that has no add-on either.
            for (const none of [undefined, '']) {
                const unnamed = [track('ar-1', 'ara', 'OpenSubtitles'), track('ar-2', 'ara', none)];
                expect(pickSecond(unnamed, 'ara', track('en-1', 'eng', none)).id).toBe('ar-1');
            }
        });

        it('is never a file that is not on the internet', () => {
            const addresses = ['file:///C:/Users/me/secret.txt', 'javascript:alert(1)', 'data:text/plain,hi', 'blob:https://x/1', '   ', '//host/a.srt', 'ftp://host/a.srt'];
            addresses.forEach((url) => expect(pickSecond([track('ar-1', 'ara', 'A', { url })], 'ara', english)).toBe(null));
            expect(pickSecond([track('ar-1', 'ara', 'A', { url: 'HTTPS://host/a.srt' })], 'ara', english).id).toBe('ar-1');
            expect(pickSecond([track('ar-1', 'ara', 'A', { url: 'http://127.0.0.1:11470/subtitles.vtt?from=x' })], 'ara', english).id).toBe('ar-1');
        });

        it('is none when no language was asked for', () => {
            expect(pickSecond([track('x', '', 'A')], '', english)).toBe(null);
        });
    });

    describe('what it says', () => {
        const lines = parseLines([
            '1', '00:00:01,000 --> 00:00:03,000', 'Do you <i>trust</i> me?', '',
            '2', '00:00:02,500 --> 00:00:04,000', 'I do.', '',
            '3', '00:00:10,000 --> 00:00:12,000', '[door slams]', '',
            '4', '00:00:20,000 --> 00:00:22,000', 'Then come.', '',
        ].join('\n'));

        it('is the line of the moment, without its markup', () => {
            expect(shownAt(lines, 1500)).toEqual(['Do you trust me?']);
        });

        it('is two lines while they are said together', () => {
            expect(shownAt(lines, 2700)).toEqual(['Do you trust me?', 'I do.']);
        });

        it('is nothing between the lines, and nothing for a sound', () => {
            expect(shownAt(lines, 5000)).toEqual([]);
            expect(shownAt(lines, 11000)).toEqual([]);
        });

        it('starts with the line and ends before its end', () => {
            expect(shownAt(lines, 20000)).toEqual(['Then come.']);
            expect(shownAt(lines, 21999)).toEqual(['Then come.']);
            expect(shownAt(lines, 22000)).toEqual([]);
        });

        it('shows every line later by its delay', () => {
            expect(shownAt(lines, 20500, 1000)).toEqual([]);
            expect(shownAt(lines, 21500, 1000)).toEqual(['Then come.']);
            expect(shownAt(lines, 19500, -1000)).toEqual(['Then come.']);
        });
    });
});
