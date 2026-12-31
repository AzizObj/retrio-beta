// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const loadSource = require('./loadSource');
const { judge, getPack } = loadSource('src/routes/Details/Streams/rightEpisode.ts');

// A made-up series whose files are counted in two ways: "The Long Night" is one episode here, and two in some files.
const TITLES = ['The First Day', 'Rain', 'A Quiet House', 'The Long Night', 'Coffee & Bread', 'Old Friends', 'The Visitor\'s Hat', 'Home', 'Harbour Lights', 'The End'];
const VIDEOS = TITLES.map((title, index) => ({ id: `tt1:3:${index + 1}`, title, season: 3, episode: index + 1 }));
const video = (episode) => VIDEOS[episode - 1];
const file = (filename, description) => ({ name: 'Add-on', description, url: `https://film/${filename}`, behaviorHints: { filename } });
const noteOf = (filename, episode, more = [], description) => {
    const stream = file(filename, description);
    return judge([stream, ...more], video(episode), VIDEOS).get(stream).note;
};
// Others with this number that say the episode, so everybody counts in the same way.
const agreeing = (episode, length = '42m') => ['A', 'B', 'C'].map((group) =>
    file(`Show.S03E${String(episode).padStart(2, '0')}.${TITLES[episode - 1].replace(/[^\w]+/g, '.')}.1080p.WEB.x264-${group}.mkv`, length));

describe('the episode that a file is', () => {
    test('is known by its title, however it is written', () => {
        for (const name of [
            'Show.S03E05.Coffee.and.Bread.1080p.WEB.x264-GRP.mkv',
            'Show (2005) - S03E05 - Coffee & Bread (1080p BluRay x265 GRP).mkv',
            'Show 3x05 Coffee & Bread.avi',
            '[Group] Show - S03E05 - COFFEE & BREAD [1080p].mkv',
        ]) expect(noteOf(name, 5)).toBe(null);
        expect(noteOf('Show.S03E07.The.Visitors.Hat.720p.HDTV.mkv', 7)).toBe(null);
        // One list has the article and another one leaves it out.
        expect(noteOf('Show.S03E04.Long.Night.1080p.mkv', 4)).toBe(null);
    });

    test('is another one when the file has the title of another one, whatever its number is', () => {
        expect(noteOf('Show.S03E05.The.Long.Night.Part.2.1080p.WEB.mkv', 5)).toBe('other');
        expect(noteOf('Show - S03E06 - Coffee & Bread (1080p).mkv', 6)).toBe('other');
        expect(noteOf('Show.3x07.Old.Friends.avi', 7)).toBe('other');
        // The right title with another number is the right file.
        expect(noteOf('Show.S03E06.Coffee.and.Bread.1080p.mkv', 5)).toBe(null);
    });

    test('is not guessed from a word that means something else', () => {
        // The title is somewhere in the name of the series, or after what is no title of an episode.
        expect(noteOf('Home.Again.S03E05.1080p.WEB.mkv', 5)).toBe(null);
        expect(noteOf('Show.S03E05.1080p.WEB.x264-Rain.mkv', 5)).toBe(null);
        expect(noteOf('Show.S03E05.Something.New.Home.1080p.mkv', 5)).toBe(null);
        // Nothing but a number says nothing.
        expect(noteOf('Show.S03E05.mkv', 5)).toBe(null);
        expect(noteOf('Show.S03E05.1080p.BluRay.x265-GRP.mkv', 5, agreeing(5))).toBe(null);
    });

    test('is in doubt when others with this number are another one', () => {
        const others = [file('Show.S03E06.Coffee.and.Bread.1080p.mkv'), file('Show.S03E06.Coffee.and.Bread.720p.mkv')];
        expect(noteOf('Show.S03E06.2160p.WEB.mkv', 6, [...agreeing(6), ...others])).toBe('maybe');
        expect(noteOf('Show.S03E06.2160p.WEB.mkv', 6, agreeing(6))).toBe(null);
    });

    test('is in doubt when it is as long as none of the others', () => {
        expect(noteOf('Show S03E05.mkv', 5, agreeing(5), '4K · 51m')).toBe('maybe');
        expect(noteOf('Show S03E05.mkv', 5, agreeing(5), '4K · 43m')).toBe(null);
        expect(noteOf('Show S03E05.mkv', 5, agreeing(5), '4K')).toBe(null);
    });

    test('is only a part when the others have twice as much', () => {
        expect(noteOf('Show S03E04.mkv', 4, agreeing(4), '4K · 21m')).toBe('part');
        expect(noteOf('Show.S03E04.The.Long.Night.Part.1.1080p.mkv', 4, agreeing(4))).toBe('part');
        expect(noteOf('Show.S03E04.The.Long.Night.(1).1080p.mkv', 4, [], '21m')).toBe(null);
        // One that does not say how long it is can be the same half.
        expect(noteOf('Show.S03E04.1080p-X.mkv', 4, [...agreeing(4), file('Show S03E04.mkv', '21m')])).toBe('maybe');
    });

    test('can come with another one in the same file', () => {
        expect(noteOf('Show.S03E05-E06.Coffee.and.Bread.&.Old.Friends.1080p.mkv', 5)).toBe(null);
        expect(noteOf('Show.S03E05-E06.Coffee.and.Bread.&.Old.Friends.1080p.mkv', 6)).toBe('later');
        expect(noteOf('Show.S03E05E06.1080p.mkv', 6, agreeing(6))).toBe(null);
        expect(noteOf('Show.S03E05-E06.Coffee.and.Bread.1080p.mkv', 6)).toBe('maybe');
    });

    test('is not known without a title that tells anything', () => {
        const numbered = [1, 2, 3].map((number) => ({ id: `tt2:1:${number}`, title: `Episode ${number}`, season: 1, episode: number }));
        const stream = file('Other.S01E02.1080p.mkv');
        expect(judge([stream], numbered[1], numbered).get(stream)).toEqual({ grade: 0, sure: true, note: null });
    });

    test('is not asked about a film, or an episode that its series does not list', () => {
        expect(judge([file('Film.2020.mkv')], null, []).size).toBe(0);
        expect(judge([file('Film.2020.mkv')], { id: 'tt3', title: 'Film' }, [{ id: 'tt3', title: 'Film' }]).size).toBe(0);
    });

    test('is sure when no other source can change it', () => {
        const sureOf = (stream, more = []) => judge([stream, ...more], video(5), VIDEOS).get(stream).sure;
        expect(sureOf(file('Show.S03E05.Coffee.and.Bread.mkv'))).toBe(true);
        expect(sureOf(file('Show.S03E05.mkv'))).toBe(false);
        expect(sureOf(file('Show.S03E05.mkv'), agreeing(5))).toBe(true);
    });

    test('is read from the description when the add-on gives no name of the file', () => {
        const stream = { name: 'Add-on 1080p', title: 'Show S03 Complete\nShow.S03E06.Coffee.and.Bread.1080p.mkv\n👤 12 💾 1.4 GB', url: 'https://film/a' };
        expect(judge([stream], video(6), VIDEOS).get(stream).note).toBe('other');
    });

    test('hears nothing from what is not text', () => {
        const odd = { name: null, description: null, behaviorHints: null, url: 'https://film/b' };
        expect(judge([odd], video(6), VIDEOS).get(odd).note).toBe(null);
    });
});

describe('names that are easy to get wrong', () => {
    const list = (...titles) => titles.map((title, index) => ({ id: `tt9:1:${index + 1}`, title, season: 1, episode: index + 1 }));
    const noteIn = (videos, episode, filename, more = []) => {
        const stream = file(filename);
        return judge([stream, ...more], videos[episode - 1], videos).get(stream).note;
    };

    test('the series has the name of one of its episodes', () => {
        const videos = list('Iron Harbour', 'Rain of Sorrows', 'The Harbour', 'Omelette Day');
        for (const name of [
            '[Subs] Iron Harbour Again - 02 (1080p) [A1B2C3D4].mkv',
            '[Subs] Iron Harbour Again - 02 - Rain of Sorrows (1080p).mkv',
            'Iron Harbour - 02v2 - Rain of Sorrows [1080p].mkv',
            'Iron.Harbour.2024.05.14.Rain.of.Sorrows.1080p.WEB.h264-GRP.mkv',
            'Iron Harbour Rain of Sorrows 1080p.mkv',
            'Iron Harbour E02 Rain of Sorrows.mkv',
        ]) expect(noteIn(videos, 2, name)).toBe(null);
        expect(noteIn(videos, 1, '[Subs] Iron Harbour Again - 02 - Rain of Sorrows (1080p).mkv')).toBe('other');
    });

    test('a title begins with a number, or with a word about files', () => {
        const videos = list('4 Days Out', '94 Meetings', 'Internal Affairs', 'Web of Lies', 'The Hybrid', 'The French Lesson');
        expect(noteIn(videos, 1, 'Show - S01E01 - 4 Days Out (1080p).mkv')).toBe(null);
        expect(noteIn(videos, 2, 'Show - S01E02 - 94 Meetings (1080p).mkv')).toBe(null);
        expect(noteIn(videos, 3, 'Show.S01E03.Internal.Affairs.1080p.mkv')).toBe(null);
        expect(noteIn(videos, 5, 'Show.S01E05.The.Hybrid.1080p.WEB.mkv')).toBe(null);
        // The number does not match the title in these, and that is seen.
        expect(noteIn(videos, 1, 'Show - S01E01 - 94 Meetings (1080p).mkv')).toBe('other');
        expect(noteIn(videos, 1, 'Show.S01E01.Internal.Affairs.1080p.mkv')).toBe('other');
        expect(noteIn(videos, 1, 'Show.S01E01.Web.of.Lies.1080p.mkv')).toBe('other');
        // Here the same words are only about the file.
        expect(noteIn(videos, 1, 'Show.S01E01.HYBRID.1080p.WEB-DL.mkv')).toBe(null);
        expect(noteIn(videos, 1, 'Show.S01E01.INTERNAL.HDTV.x264-GRP.mkv')).toBe(null);
        expect(noteIn(videos, 1, 'Show - S01E01 - 4K.HDR.mkv')).toBe(null);
    });

    test('the title comes after a language or a version', () => {
        const videos = list('Coffee and Bread', 'Old Friends');
        expect(noteIn(videos, 2, 'Show.S01E02.FRENCH.Coffee.and.Bread.1080p.WEB.mkv')).toBe('other');
        expect(noteIn(videos, 2, 'Show.S01E02v2.Coffee.and.Bread.1080p.mkv')).toBe('other');
        expect(noteIn(videos, 1, 'Show_S01E01_Coffee_and_Bread_1080p.mkv')).toBe(null);
    });

    test('a number in brackets', () => {
        const videos = list('Harvest', 'Snow');
        expect(noteIn(videos, 1, 'Show [1.02] Snow 1080p.mkv')).toBe('other');
        expect(noteIn(videos, 2, '[1.02] Snow.mkv')).toBe(null);
        expect(getPack(file('Show.[3.14].1080p.mkv'))).toBe('show # 1080p');
    });

    test('a short title is not a part of a longer word', () => {
        const videos = list('The End', 'Endgame', 'The Job');
        expect(noteIn(videos, 2, 'Show.S01E02.End.Game.1080p.mkv')).toBe(null);
        expect(noteIn(videos, 3, 'Show.S01E03.The.Job.1080p.mkv')).toBe(null);
        expect(noteIn(videos, 2, 'Show.S01E02.The.Job.1080p.mkv')).toBe('other');
    });

    test('two parts are two episodes of the list', () => {
        const videos = list('Harvest', 'The Flood (Part 1)', 'The Flood (Part 2)', 'The Flood, Part III', 'Snow');
        expect(noteIn(videos, 2, 'Show.S01E02.The.Flood.Part.1.1080p.mkv')).toBe(null);
        expect(noteIn(videos, 2, 'Show.S01E03.The.Flood.Part.1.1080p.mkv')).toBe(null);
        expect(noteIn(videos, 2, 'Show.S01E02.The.Flood.Part.2.1080p.mkv')).toBe('other');
        expect(noteIn(videos, 2, 'Show - S01E03 - The Flood (2) (1080p).mkv')).toBe('other');
        expect(noteIn(videos, 4, 'Show - S01E04 - The Flood Pt. 3 (1080p).mkv')).toBe(null);
        // Only its number tells which one it is.
        expect(noteIn(videos, 2, 'Show.S01E02.The.Flood.1080p.mkv')).toBe(null);
        expect(noteIn(videos, 2, 'Show.S01E03.The.Flood.1080p.mkv')).toBe('other');
        expect(noteIn(videos, 3, 'Show.S01E02-E03.The.Flood.1080p.mkv')).toBe('later');
    });

    test('several episodes in one file', () => {
        const videos = list('Harvest', 'Snow', 'Old Friends', 'Coffee and Bread');
        for (const name of ['Show.S01E01-S01E02.Harvest.and.Snow.1080p.mkv', 'Show.S01E01E02.Harvest.Snow.mkv', 'Show 1x01-1x02 Harvest & Snow.mkv', 'Show.S01E01-02.Harvest.Snow.1080p.mkv']) {
            expect(noteIn(videos, 1, name)).toBe(null);
            expect(noteIn(videos, 2, name)).toBe('later');
        }
    });

    test('parts that are known do not say how long the episode is', () => {
        const videos = list('Harvest', 'The Long Night', 'Snow');
        const sized = (filename, length) => file(filename, length);
        const parts = ['A', 'B', 'C'].map((group) => sized(`Show.S01E02.The.Long.Night.Part.1.1080p-${group}.mkv`, '21m'));
        const whole = sized('Show.S01E02.1080p.mkv', '42m');
        const verdicts = judge([...parts, whole], videos[1], videos);
        expect(verdicts.get(whole).note).toBe(null);
        expect(parts.map((part) => verdicts.get(part).note)).toEqual(['part', 'part', 'part']);
    });

    test('an id from a list of anime has no season in it', () => {
        const videos = ['First Battle', 'Second Battle', 'Third Battle'].map((title, index) => ({ id: `kitsu:7442:${index + 1}`, title, season: 1, episode: index + 1 }));
        expect(noteIn(videos, 2, 'Show.S01E03.1080p.mkv')).toBe('maybe');
        expect(noteIn(videos, 2, 'Show.S01E02.1080p.mkv')).toBe(null);
    });
});

describe('the release that a file is of', () => {
    test('is the same for every episode of it', () => {
        const one = getPack(file('Show (2005) - S03E05 - Coffee & Bread (1080p BluRay x265 GRP).mkv'));
        expect(one).toBe('show 2005 # 1080p bluray x265 grp');
        expect(getPack(file('Show (2005) - S03E08-E09 - Home & Harbour Lights (1080p BluRay x265 GRP).mkv'))).toBe(one);
        expect(getPack(file('Show (2005) - S03E05 - Coffee & Bread (1080p BluRay x265 Other).mkv'))).not.toBe(one);
        expect(getPack(file('Film.2020.1080p.mkv'))).toBe(null);
        // Nothing tells the release here.
        expect(getPack(file('Show S03E05.mkv'))).toBe(null);
        expect(getPack(file('[Subs] Show - S04E05 (1080p) [A1B2C3D4].mkv'))).toBe(getPack(file('[Subs] Show - S04E06 (1080p) [9F8E7D6C].mkv')));
        expect(getPack(file('[Subs] Show - 1085 (1080p).mkv'))).toBe(getPack(file('[Subs] Show - 1086 (1080p).mkv')));
    });

    test('has nothing of a link in it', () => {
        expect(getPack(file('https://host.example/my-key/Show.S01E05.1080p.WEB-GRP.mkv?token=secret123'))).toBe('show # 1080p web grp');
        expect(getPack(file('Show.S01E05.1080p.WEB-GRP.mkv?token=secret123'))).toBe('show # 1080p web grp');
        expect(getPack(file('https://host.example/my-key/\nhttps://host.example/my-key/Show.S01E05.1080p.WEB-GRP.mkv'))).toBe('show # 1080p web grp');
        expect(getPack(file('📁 https://host.example/Show.S01E05.1080p.WEB-GRP.mkv?secret123'))).toBe('show # 1080p web grp');
        expect(getPack(file(`Show.S01E05.1080p.WEB.${'a1b2c3d4'.repeat(5)}.mkv`))).toBe(null);
    });
});
