// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect */

const loadSource = require('./loadSource');
const rightFilm = loadSource('src/routes/Details/Streams/rightFilm.ts');
const { chooseSource } = loadSource('src/routes/Details/chooseSource.ts');
const weigh = loadSource('src/routes/Details/Streams/weigh.ts').default;
const pickBest = loadSource('src/routes/Details/Streams/pickBest.ts').default;
const { judgeNext } = loadSource('src/routes/Player/newLink.ts');
const { default: judge, getOddMinutes, readFilm } = rightFilm;

const MINUTE = 60 * 1000;
const film = (name, year, minutes = null) => ({ name, year, length: minutes !== null ? minutes * MINUTE : null });
const file = (filename, description) => ({ name: 'Add-on', description, url: `https://film/${filename ?? description}`, behaviorHints: { filename } });
const verdictOf = (wanted, filename, description, more = []) => {
    const stream = file(filename, description);
    return judge([stream, ...more], wanted).get(stream);
};
const noteOf = (...args) => verdictOf(...args).note;
const isProven = (...args) => { const { note, grade } = verdictOf(...args); return note === null && grade === 0; };

const HARBOUR_2 = film('The Harbour: Part 2', 2011, 130);
const HARBOUR = film('Harbour Lights', 2021, 155);
const ROCKET_2 = film('Rocket II', 1979);

describe('the film that a file is', () => {
    test('is known by its number, however it is written', () => {
        for (const name of [
            'The.Harbour.Part.2.2011.2160p.UHD.BluRay.x265-GRP.mkv',
            '08. The Harbour - Part II (2011) 2160p.mkv',
            'The.Harbour.Pt.2.1080p.mkv',
            'The Harbour Part2 720p.mkv',
            'The.Harbour.p2.1080p.BluRay.x265-GRP.mkv',
            'The Harbour Part Two 2011.mkv',
            'The Harbour 8 Part-2 (2011) 720p.mkv',
        ]) expect(isProven(HARBOUR_2, name)).toBe(true);
        expect(isProven(ROCKET_2, 'Rocket.2.1979.1080p.mkv')).toBe(true);
        expect(isProven(film('Rocket: Vol. 1', 2003), 'Rocket.Volume.1.1080p.mkv')).toBe(true);
    });

    test('is another one with another number, also when the year is only one away', () => {
        for (const name of [
            'The.Harbour.Part.1.2010.2160p.UHD.BluRay.x265-GRP.mkv',
            'The Harbour - Part I (2010).mkv',
            'The.Harbour.Part.One.1080p.mkv',
            'The.Harbour.Part.1.2011.2160p.mkv',
        ]) expect(noteOf(HARBOUR_2, name)).toBe('otherFilm');
        expect(noteOf(film('Rocket', 1976), 'Rocket.IV.1985.1080p.mkv')).toBe('otherFilm');
        expect(noteOf(film('Rocket', 1976), 'Rocket 3 720p.mkv')).toBe('otherFilm');
        // The name in another language, with the number that is the same in all of them.
        expect(noteOf(HARBOUR_2, 'Il Porto - Parte 1 (2010) 1080p.mkv')).toBe('otherFilm');
        expect(noteOf(HARBOUR_2, 'Il Porto - Parte II (2011) 1080p.mkv')).toBe(null);
    });

    test('can be the first one when the number is missing', () => {
        expect(noteOf(HARBOUR_2, 'The.Harbour.1080p.BluRay.mkv')).toBe('maybeFilm');
        expect(noteOf(HARBOUR_2, 'The.Harbour.2011.1080p.BluRay.mkv')).toBe(null);
        expect(noteOf(ROCKET_2, 'Rocket.1976.1080p.mkv')).toBe('otherFilm');
    });

    test('is another one with the same name from other years', () => {
        expect(noteOf(HARBOUR, 'Harbour.Lights.1984.1080p.BluRay.mkv')).toBe('otherFilm');
        expect(noteOf(film('Harbour Lights', 1984), 'Harbour.Lights.2021.2160p.mkv')).toBe('maybeFilm');
        expect(noteOf(HARBOUR, 'Harbour.Lights.2020.1080p.mkv')).toBe(null);
        // The same film came out again.
        expect(noteOf(film('Harbour Lights', 1982), 'Harbour.Lights.The.Final.Cut.2007.1080p.mkv')).toBe(null);
        expect(noteOf(film('Harbour Lights', 1982), 'Harbour.Lights.1982.Remastered.2012.mkv')).toBe(null);
    });

    test('keeps its number when that is a part of the name, or a year', () => {
        expect(isProven(film('1917', 2019), '1917.2019.2160p.mkv')).toBe(true);
        expect(isProven(film('2012', 2009), '2012.2009.1080p.mkv')).toBe(true);
        expect(isProven(film('Runner 2049', 2017), 'Runner.2049.2017.2160p.mkv')).toBe(true);
        expect(noteOf(film('Runner 2049', 2017), 'Бегущий 2049. BDRemux.mkv')).toBe(null);
        expect(isProven(film('Rocket 13', 1995), 'Rocket.13.1995.mkv')).toBe(true);
        expect(noteOf(film('Rocket 13', 1995), 'Rocket.11.2019.mkv')).toBe('otherFilm');
        expect(isProven(film('Letter X', 1992), 'Letter.X.1992.mkv')).toBe(true);
    });

    test('has a number of its own that the files with its year show', () => {
        const wanted = film('Star Road', 1977);
        const more = [file('Star.Road.Episode.IV.A.New.Day.1977.1080p.mkv')];
        expect(noteOf(wanted, 'Star Road Episode IV A New Day 1080p.mkv', undefined, more)).toBe(null);
        expect(noteOf(wanted, 'Star Road Episode V 1080p.mkv', undefined, more)).toBe('otherFilm');
        // Until such a file comes, somebody else can still show it.
        expect(verdictOf(wanted, 'Star Road Episode IV A New Day 1080p.mkv')).toMatchObject({ note: 'otherFilm', sure: false });
    });

    test('is not an episode or an extra', () => {
        expect(noteOf(HARBOUR, 'Harbour.Lights.S02E07.1080p.mkv')).toBe('otherFilm');
        expect(noteOf(HARBOUR, 'Harbour.Lights.2021.Trailer.1080p.mkv')).toBe('otherFilm');
        expect(noteOf(HARBOUR, 'harbour.lights.2021.sample.mkv')).toBe('otherFilm');
        expect(noteOf(HARBOUR, 'Harbour.Lights.2021.720p.With.Sample.mp4')).toBe(null);
        expect(noteOf(film('Trailer Town', 2006), 'Trailer.Town.2006.mkv')).toBe(null);
    });

    test('is not read from numbers about the picture, the sound or the size', () => {
        for (const name of ['Harbour.Lights.5.1.1080p.mkv', 'Harbour.Lights.1920.1080.BluRay.mkv', 'Harbour Lights 1920x1080 x264.mkv', 'Harbour Lights 10 bit 1080p.mkv', 'Harbour.Lights.8GB.1080p.mkv', 'Harbour.Lights.P8.2160p.DV.mkv', 'Harbour Lights 35 Aniversario 1080p.mkv', 'Harbour Lights 35th Anniversary 1080p.mkv', 'Harbour Lights 60 fps 2160p.mkv']) {
            expect(noteOf(HARBOUR, name)).toBe(null);
        }
        expect(isProven(ROCKET_2, 'Rocket.2.1080p.mkv')).toBe(true);
        expect(isProven(ROCKET_2, 'Rocket.2.5.1.1080p.mkv')).toBe(true);
        expect(isProven(ROCKET_2, 'Rocket.2.P8.1979.2160p.DV.mkv')).toBe(true);
        expect(noteOf(ROCKET_2, 'Raketa.2.2160p.WEB-DL.DV.P8.1.HDR.mkv')).toBe(null);
        expect(isProven(film('Moon Unit 2.0', 2009), 'Moon.Unit.2.0.1080p.mkv')).toBe(true);
        expect(isProven(film('1920', 2008), '1920.1080p.mkv')).toBe(true);
    });

    test('has the number that a word like "Part" stands before', () => {
        const [first, second] = [film('King IV, Part 1', 2012), film('King IV, Part 2', 2012)];
        expect(isProven(first, 'King.IV.Part.1.2012.1080p.mkv')).toBe(true);
        expect(isProven(second, 'King.IV.Part.2.2012.1080p.mkv')).toBe(true);
        expect(noteOf(first, 'King.IV.Part.2.2012.1080p.mkv')).toBe('otherFilm');
        expect(noteOf(ROCKET_2, 'ROCKET 2 part1.avi')).toBe(null);
        expect(noteOf(ROCKET_2, 'Rocket.3.Part.2.1080p.mkv')).toBe('otherFilm');
    });

    test('is another one when only the number is right', () => {
        expect(noteOf(film('Harbour: Part Two', 2024), 'Harbour.Part.2.2000.1080p.mkv')).toBe('otherFilm');
        expect(noteOf(film('Rocket II', 1981), 'Rocket.II.2009.1080p.mkv')).toBe('maybeFilm');
        // It came out again.
        expect(noteOf(film('Rocket II', 1981), 'Rocket.II.2009.Remastered.1080p.mkv')).toBe(null);
        expect(noteOf(film('Harbour Lights', 1997), 'Harbour.Lights.3D.2012.1080p.mkv')).toBe(null);
        expect(noteOf(film('Harbour Lights', 1997), 'Harbour Lights (2004) DVDRip.avi', 'Harbour Lights Special Edition')).toBe(null);
    });

    test('is known in Arabic too', () => {
        const wanted = film('أضواء الميناء: الجزء الثاني', 2011);
        for (const name of ['أضواء.الميناء.الجزء.الثاني.1080p.mkv', 'أضواء الميناء الجزء ٢ 1080p.mkv', 'أضواء الميناء 2 (2011).mkv']) expect(isProven(wanted, name)).toBe(true);
        expect(noteOf(wanted, 'أضواء الميناء الجزء الأول 1080p.mkv')).toBe('otherFilm');
        expect(isProven(film('Harbour Lights: Part Two', 2011), 'Harbour.Lights.الجزء.الثاني.1080p.mkv')).toBe(true);
        expect(isProven(film('Rocket: Vol. 2', 2004), undefined, 'Rocket Volumen 2 by somebody')).toBe(true);
        // A number that nobody here can read.
        expect(noteOf(HARBOUR_2, 'The.Harbour.Parte.Due.1080p.mkv')).toBe(null);
    });

    test('is known by the rest of its name', () => {
        const eight = film('Star Road: Episode VIII - The Last Light', 2017);
        expect(isProven(eight, 'Star.Road.The.Last.Light.1080p.mkv')).toBe(true);
        expect(isProven(eight, 'The.Last.Light.2017.1080p.mkv')).toBe(true);
        expect(noteOf(eight, 'Star Road Episode IV The Last Light (2017).mkv')).toBe(null);
        const street = film('Dark Street Part Two: 1978', 2021);
        expect(isProven(street, 'Dark.Street.1978.1080p.mkv', 'Dark Street Part Two 1978 2021')).toBe(true);
        expect(noteOf(street, 'Dark.Street.1994.1080p.mkv')).toBe('otherFilm');
        expect(noteOf(street, 'Dark.Street.Part.One.1994.2021.1080p.mkv')).toBe('otherFilm');
    });

    test('is not proven by its year, by other words after its name, or by an earlier film that came out again', () => {
        for (const [wanted, name] of [
            [film('The Harbour Reloaded', 2003), 'The.Harbour.Revolutions.2003.2160p.mkv'],
            [film('1917', 2019), 'The.King.2019.mkv'],
            [film('It', 2017), 'It.Comes.Again.2017.1080p.mkv'],
            [film('It: Chapter Two', 2019), 'Let.It.Rain.2019.1080p.mkv'],
            [HARBOUR, 'Harbour.Lights.Drifter.2020.1080p.mkv'],
        ]) expect(verdictOf(wanted, name)).toMatchObject({ grade: 1, note: null });
        expect(noteOf(HARBOUR, 'Harbour.Lights.1984.Remastered.2160p.mkv')).toBe('otherFilm');
        expect(noteOf(film('Moon Unit: 3.0+1.0', 2021), 'Moon.Unit.3.0.You.Can.Not.Go.2012.1080p.mkv')).toBe('otherFilm');
        for (const name of ['Harbour.Lights.IMAX.2021.mkv', 'Harbour Lights Огни гавани 2021.mkv', 'Harbour.Lights.Extended.Edition.2021.mkv', 'Harbour Lights aka Luces del Puerto 2021.mkv']) expect(isProven(HARBOUR, name)).toBe(true);
    });

    test('is not a film about the film', () => {
        for (const name of ['The Making of Harbour Lights (Play All).mp4', 'Harbour Lights Deleted Scenes 720p.mkv', 'Harbour.Lights.2021.Featurettes.mkv']) expect(noteOf(HARBOUR, name)).toBe('otherFilm');
        expect(noteOf(HARBOUR, undefined, 'Harbour Lights (2021) Theatrical Trailer 4k x265')).toBe('otherFilm');
        expect(noteOf(HARBOUR, undefined, 'Harbour Lights 2021 + Deleted Scenes 1080p')).toBe(null);
        expect(noteOf(HARBOUR, undefined, 'Harbour.Lights.2021.Telesync.Inc.Sample')).toBe(null);
    });

    test('is what its release says, when the file leaves it open', () => {
        const king = film('The Lion House', 1994);
        expect(isProven(king, 'The.Lion.House.3D.2011.x264.mkv', 'The Lion House (1994) BDRip 1080p')).toBe(true);
        expect(isProven(film('Star Road', 1977), 'Star Road Episode IV A New Day.mkv', 'Star Road Episode IV A New Day 1977')).toBe(true);
        // The year of a release is not the one of every file in it.
        expect(noteOf(film('Alone', 1979), '1. Alone, le retour (1979).mkv', 'Alone & Hunter 2012 [1080p]')).toBe(null);
        expect(noteOf(HARBOUR_2, 'The.Harbour.Part.1.mkv', 'The Harbour Part 2 2011')).toBe('otherFilm');
    });

    test('has no other number because one name of many has the wrong year', () => {
        const wanted = film('The Father', 1972);
        const [bad, second, third] = [file(undefined, 'The Father Part 2 1972 DVDRip'), file('The Father Part II (1974) BluRay.mkv'), file('The.Father.Part.II.1974.1080p.mkv')];
        const verdicts = judge([bad, second, third], wanted);
        for (const stream of [bad, second, third]) expect(verdicts.get(stream).note).toBe('otherFilm');
    });

    test('is read quickly from a name without an end', () => {
        const began = Date.now();
        judge([file('word '.repeat(20000)), file('5.1 '.repeat(20000)), file('1080 '.repeat(20000))], film('word '.repeat(32000), 2021));
        expect(Date.now() - began).toBeLessThan(500);
    });

    test('is read from the release when the file says nothing, and a release with many films says nothing', () => {
        expect(noteOf(HARBOUR_2, 'movie.mkv', 'The Harbour Part 1 (2010) 1080p\nseeds 4')).toBe('otherFilm');
        expect(noteOf(HARBOUR_2, undefined, 'The Harbour Part 1 (2010) 1080p')).toBe('otherFilm');
        expect(noteOf(HARBOUR_2, 'movie.mkv', 'The Harbour 1-8 Collection (2001-2011) 1080p')).toBe(null);
        expect(noteOf(HARBOUR_2, 'The.Harbour.Part.2.2011.mkv', 'The Harbour Part 1 (2010)')).toBe(null);
        expect(noteOf(ROCKET_2, 'movie.mkv', 'Rocket Trilogy 1080p')).toBe(null);
    });

    test('comes after another one in a file with both', () => {
        expect(noteOf(film('Rocket: Vol. 2', 2004), 'Rocket.Vol.1.&.2.1080p.mkv')).toBe('laterFilm');
        expect(noteOf(film('Rocket: Vol. 1', 2003), 'Rocket.Vol.1.&.2.1080p.mkv')).toBe(null);
    });

    test('stays unknown when the name only holds the name of the film', () => {
        for (const [wanted, name] of [
            [film('The Harbour', 1999), 'The.Harbour.Revisited.1080p.mkv'],
            [film('It', 2017), 'Do.It.Yourself.1080p.mkv'],
            [film('Harbour Lights', 2021), 'video.mkv'],
        ]) expect(verdictOf(wanted, name)).toMatchObject({ grade: 1, note: null });
    });

    test('has the length of the film, when somebody has a file that long', () => {
        const more = [file('A.mkv', '2h 10m')];
        expect(noteOf(HARBOUR_2, 'video.mkv', '2h 26m', more)).toBe('maybeFilm');
        expect(noteOf(HARBOUR_2, 'video.mkv', '2h 26m')).toBe(null);
        expect(noteOf(HARBOUR_2, 'video.Extended.mkv', '2h 26m', more)).toBe(null);
        expect(noteOf(HARBOUR_2, 'The.Harbour.Part.2.2011.mkv', '1h 5m', more)).toBe('partFilm');
        expect(noteOf(HARBOUR_2, 'The.Harbour.Part.2.2011.mkv', '2h 26m', more)).toBe(null);
    });
});

describe('the film of a page', () => {
    const page = { type: 'movie', name: 'Harbour Lights', releaseInfo: '2021', released: null, runtime: '155 min' };

    test('has its year and its length', () => {
        expect(readFilm(page)).toEqual(film('Harbour Lights', 2021, 155));
        expect(readFilm({ ...page, runtime: '2h 35min' })).toEqual(film('Harbour Lights', 2021, 155));
        expect(readFilm({ ...page, releaseInfo: null, runtime: null })).toEqual(film('Harbour Lights', null));
        expect(readFilm({ ...page, runtime: '1h 30' }).length).toBe(90 * MINUTE);
        expect(readFilm({ ...page, releaseInfo: null, released: '2021-05-01T00:00:00.000Z' }).year).toBe(2021);
        expect(readFilm(undefined)).toBe(null);
        expect(readFilm({ ...page, type: 'series' })).toBe(null);
        expect(readFilm(null)).toBe(null);
    });

    test('without a year or a name calls nothing wrong by them', () => {
        expect(noteOf(film('Harbour Lights', null), 'Harbour.Lights.1984.mkv')).toBe(null);
        expect(judge([file('a.mkv')], film('', 2021)).size).toBe(0);
        expect(judge([file('a.mkv')], film('!!!', 2021)).size).toBe(0);
    });
});

describe('a file that plays', () => {
    const odd = (filename, minutes, isStrange) => getOddMinutes(file(filename), HARBOUR_2, minutes * MINUTE, isStrange);

    test('says how much too long or too short it is, when its name does not say which film it is', () => {
        expect(odd('video.mkv', 146)).toBe(16);
        expect(odd('video.mkv', 90)).toBe(-40);
        // The names of the film and of another cut count more than a length from a list.
        expect(odd('The.Harbour.Part.2.2011.mkv', 146)).toBe(null);
        expect(odd('video.Extended.mkv', 146)).toBe(null);
        // Nobody can explain the half of a film, or a sound that no subtitle is about.
        expect(odd('The.Harbour.Part.2.2011.mkv', 64)).toBe(-66);
        expect(odd('The.Harbour.Part.2.2011.mkv', 146, true)).toBe(16);
    });

    test('says nothing of a length that fits, or that nobody knows', () => {
        expect(odd('video.mkv', 137)).toBe(null);
        expect(odd('video.mkv', 125, true)).toBe(null);
        expect(getOddMinutes(file('video.mkv'), film('Short', 2011, 20), 25 * MINUTE)).toBe(null);
        expect(getOddMinutes(file('video.mkv'), film('Harbour', 2011), 146 * MINUTE)).toBe(null);
        expect(getOddMinutes(file('video.mkv'), HARBOUR_2, null)).toBe(null);
        expect(getOddMinutes(file('video.mkv'), HARBOUR_2, 0)).toBe(null);
        expect(getOddMinutes(file('video.mkv'), HARBOUR_2, Infinity)).toBe(null);
        expect(getOddMinutes(null, HARBOUR_2, 146 * MINUTE)).toBe(null);
        expect(getOddMinutes(file('video.mkv'), null, 146 * MINUTE)).toBe(null);
    });

    test('that was called another film already says it only once', () => {
        expect(odd('The.Harbour.Part.1.2010.mkv', 146, true)).toBe(null);
    });
});

describe('the button of a film', () => {
    const wrong = file('The.Harbour.Part.1.2010.2160p.BluRay.mkv', '2160p');
    const right = file('The.Harbour.Part.2.2011.1080p.BluRay.mkv', '1080p');
    const unknown = file('film.mkv', '2160p');
    const resources = (streams) => [{ addon: { transportUrl: 'https://one', manifest: { id: 'one' } }, content: { type: 'Ready', content: streams } }];
    const scalesOf = (streams, wanted = HARBOUR_2) => weigh(resources(streams), { video: null, videos: [], film: wanted, chosen: null });
    const choose = (streams, more = {}) => chooseSource(resources(streams), {
        saved: null, savedAddon: null, isStarted: false, hasSavedLink: false, isLate: true, isRankingLate: true, isBroken: () => false,
        ranking: { quality: null, size: null, readyFirst: false }, scales: scalesOf([wrong, right, unknown]), ...more,
    });

    test('never takes another film while the right one is there, whatever its picture', () => {
        expect(choose([wrong, right]).stream).toBe(right);
        expect(choose([wrong, right], { ranking: null }).stream).toBe(right);
        // With nothing else, the nearest one plays, and the person reads what it is.
        expect(choose([wrong]).stream).toBe(wrong);
    });

    test('leaves another film that somebody has started, unless they took it by hand', () => {
        const started = { saved: wrong, savedAddon: 'https://one', isStarted: true, hasSavedLink: true };
        expect(choose([wrong, right], started)).toMatchObject({ stream: right, isSame: false, canGoOn: false });
        expect(choose([wrong, right], { ...started, isChecked: true })).toMatchObject({ stream: wrong, isSame: true, canGoOn: true });
    });

    test('goes on at once with the right one, also before the add-ons answer', () => {
        const waiting = [{ addon: { transportUrl: 'https://one', manifest: { id: 'one' } }, content: { type: 'Loading' } }];
        expect(chooseSource(waiting, {
            saved: right, savedAddon: 'https://one', isStarted: true, hasSavedLink: true, isLate: false, isRankingLate: false, isBroken: () => false,
            ranking: null, scales: weigh(waiting, { video: null, videos: [], film: HARBOUR_2, chosen: null }),
        }).canGoOn).toBe(true);
    });

    test('looks at the name of the saved one itself, whatever another file with the same name is', () => {
        const [saved, other] = [file('movie.mkv', 'Harbour Lights 1984'), file('movie.mkv', 'Harbour Lights 2021')];
        expect(scalesOf([other], HARBOUR).judgeSaved(saved).note).toBe('otherFilm');
        const torrent = { infoHash: 'a'.repeat(40), fileIdx: 1 };
        expect(scalesOf([{ ...other, ...torrent }], HARBOUR).judgeSaved({ name: 'x', ...torrent }).grade).toBe(0);
    });

    test('is not sure of a length before somebody has the right one', () => {
        const [short, long] = [file('film.mkv', '1h 00m'), file('other.mkv', '2h 10m')];
        expect(judge([short], HARBOUR_2).get(short)).toEqual({ grade: 1, sure: false, note: null });
        expect(judge([short, long], HARBOUR_2).get(short)).toEqual({ grade: 2, sure: true, note: 'partFilm' });
    });

    test('goes on with a name that says nothing when the known one stops', () => {
        expect(judgeNext(right, [wrong, unknown], null, [], HARBOUR_2).usable).toEqual([unknown]);
    });

    test('counts the picture before a name that says nothing, and the known one first between two that are alike', () => {
        const wish = { quality: null, size: null, readyFirst: false };
        const best = file('The.Harbour.Part.2.2011.2160p.mkv', '2160p');
        expect(pickBest([right, unknown], wish, scalesOf([right, unknown]))[0]).toBe(unknown);
        expect(pickBest([unknown, best], wish, scalesOf([unknown, best]))[0]).toBe(best);
        // The order of the add-ons stays when nothing is ranked.
        expect(pickBest([unknown, best], null, scalesOf([unknown, best]))[0]).toBe(unknown);
    });

    test('goes to the right film when another one stopped', () => {
        const { right: found, compare } = judgeNext(wrong, [right, unknown], null, [], HARBOUR_2);
        expect(found).toContain(right);
        expect(compare(right)).toMatchObject({ keepsPlace: false, isRight: true, offersPlace: false, note: null });
    });
});
