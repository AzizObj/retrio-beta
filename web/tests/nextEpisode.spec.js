// Copyright (C) 2026 The Noir Authors

/* global describe, test, expect, afterEach */

const loadSource = require('./loadSource');
const { askForEpisode, chooseForEpisode, getPlayerLink, isSafe, isTimeToChoose } = loadSource('src/routes/Player/nextEpisode.ts');
const { chooseSource } = loadSource('src/routes/Details/chooseSource.ts');
const { describeSource } = loadSource('src/routes/Details/Streams/likeness.ts');
const weigh = loadSource('src/routes/Details/Streams/weigh.ts').default;

const TITLES = ['The First Day', 'Rain in May', 'A Quiet House', 'The Long Night', 'Coffee & Bread', 'Old Friends'];
const VIDEOS = TITLES.map((title, index) => ({ id: `tt1:1:${index + 1}`, title, season: 1, episode: index + 1 }));
const file = (filename, name = '1080p', more) => ({ name, description: name, url: `https://film/${filename}`, behaviorHints: { filename, ...more } });
const addon = (id, ...streams) => ({ addon: { transportUrl: `https://${id}/manifest.json`, manifest: { id } }, content: { type: 'Ready', content: streams } });
const loading = (id) => ({ ...addon(id), content: { type: 'Loading' } });
const BEST = { quality: null, size: null, readyFirst: false };
const wish = (episode, more) => ({ video: VIDEOS[episode - 1], videos: VIDEOS, chosen: null, running: null, ranking: BEST, isBroken: () => false, ...more });
const nameOf = (found) => found?.stream.behaviorHints.filename ?? null;
const take = (stream, id, left = []) => ({ ...describeSource(stream, id), left });

// Its number is one behind from the fourth episode on, and it is the only one with this quality.
const wrong = file('Show S01E05.mkv', '4K');
const other = file('Show.S01E05.The.Long.Night.Part.2.1080p.WEB-X.mkv');
const right = file('Show.S01E05.Coffee.and.Bread.1080p.BluRay.x265-GRP.mkv');
const web = file('Show.S01E05.Coffee.and.Bread.1080p.WEB-DL.H264-WEB.mkv');
const small = file('Show.S01E05.Coffee.and.Bread.720p.WEB-DL.H264-WEB.mkv', '720p');

describe('the source of the next episode', () => {
    test('is the right episode before it is the best picture', () => {
        expect(nameOf(chooseForEpisode([addon('a', wrong, other, web, right)], wish(5)))).toBe(web.behaviorHints.filename);
        // Without a sign of another way to count, the best picture is fine.
        expect(nameOf(chooseForEpisode([addon('a', wrong, web, right)], wish(5)))).toBe(wrong.behaviorHints.filename);
    });

    test('is the one that the person took for the series, from whichever add-on has it', () => {
        const chosen = take(file('Show.S01E04.The.Long.Night.1080p.BluRay.x265-GRP.mkv'), 'b');
        expect(nameOf(chooseForEpisode([addon('a', wrong, web), addon('b', small, right)], wish(5, { chosen })))).toBe(right.behaviorHints.filename);
        expect(chooseForEpisode([addon('a', wrong, right), addon('b', small)], wish(5, { chosen })).base).toBe('https://a/manifest.json');
        // Nobody has the release, and then the same picture is the nearest.
        expect(nameOf(chooseForEpisode([addon('a', wrong, small, web)], wish(5, { chosen })))).toBe(web.behaviorHints.filename);
        // Nobody has anything like it, so the best plays.
        expect(nameOf(chooseForEpisode([addon('a', small, wrong)], wish(5, { chosen })))).toBe(wrong.behaviorHints.filename);
    });

    test('is what the person took also above the limits of the settings', () => {
        const chosen = take(file('Show.S01E04.The.Long.Night.1080p.BluRay.x265-GRP.mkv'), 'a');
        const ranking = { ...BEST, quality: '720p' };
        expect(nameOf(chooseForEpisode([addon('a', small, web, right)], wish(5, { chosen, ranking })))).toBe(right.behaviorHints.filename);
        expect(nameOf(chooseForEpisode([addon('a', small, web, right)], wish(5, { ranking })))).toBe(small.behaviorHints.filename);
    });

    test('is never what the person left for another one, as long as there is something else', () => {
        const chosen = take(file('Show.S01E04.The.Long.Night.1080p.BluRay.x265-GRP.mkv'), 'a', ['show # 1080p web dl h264 web']);
        expect(nameOf(chooseForEpisode([addon('a', web, small)], wish(5, { chosen })))).toBe(small.behaviorHints.filename);
        expect(nameOf(chooseForEpisode([addon('a', web)], wish(5, { chosen })))).toBe(web.behaviorHints.filename);
    });

    test('is of the release that plays now, when nobody took anything', () => {
        const running = file('Show.S01E04.The.Long.Night.1080p.BluRay.x265-GRP.mkv');
        expect(nameOf(chooseForEpisode([addon('a', wrong, web, right)], wish(5, { running })))).toBe(right.behaviorHints.filename);
        const group = { bingeGroup: 'one' };
        const sameGroup = file('b.mkv', '1080p', group);
        expect(nameOf(chooseForEpisode([addon('a', wrong, web, sameGroup)], wish(5, { running: file('a.mkv', '1080p', group) })))).toBe('b.mkv');
    });

    test('is left to the page when there is nothing good', () => {
        expect(chooseForEpisode([], wish(5))).toBe(null);
        expect(chooseForEpisode([addon('a', other)], wish(5))).toBe(null);
        expect(chooseForEpisode([addon('a', { name: 'website', externalUrl: 'https://a.example' })], wish(5))).toBe(null);
    });

    test('is the whole episode before it is within the limits of the settings', () => {
        const half = file('Show.S01E05.Coffee.and.Bread.Part.1.720p.WEB-X.mkv', '720p');
        const ranking = { ...BEST, quality: '720p' };
        expect(nameOf(chooseForEpisode([addon('a', half, right)], wish(5, { ranking })))).toBe(right.behaviorHints.filename);
    });

    test('comes from the add-on that the person took from, when nothing else tells two apart', () => {
        const bare = (name) => ({ name, description: '1080p', url: `https://film/${name}`, behaviorHints: {} });
        const [one, two] = [bare('one'), bare('two')];
        expect(chooseForEpisode([addon('a', one), addon('b', two)], wish(5, { chosen: take(two, 'b') })).base).toBe('https://b/manifest.json');
    });

    test('is not one that has to be fetched first while another one is there', () => {
        const [slow, fast, sharp] = [{ ...web, name: '[RD download] 1080p' }, { ...file('Show.S01E05.Coffee.and.Bread.1080p.BluRay.x265-OTHER.mkv'), name: '[RD+] 1080p' }, { ...file('Show.S01E05.Coffee.and.Bread.2160p.x265-OTHER.mkv', '4K'), name: '[RD+] 4K' }];
        const running = file('Show.S01E04.The.Long.Night.1080p.WEB-DL.H264-WEB.mkv');
        const pick = (streams, more) => nameOf(chooseForEpisode([addon('a', ...streams)], wish(5, more)));
        const chosen = take(web, 'a');
        expect(pick([slow, fast], { chosen })).toBe(fast.behaviorHints.filename);
        expect(pick([slow, fast], { running })).toBe(fast.behaviorHints.filename);
        // The picture that the person took is worth the time, unless they want what starts at once.
        expect(pick([sharp, slow], { chosen })).toBe(slow.behaviorHints.filename);
        expect(pick([sharp, slow], { chosen, ranking: { ...BEST, readyFirst: true } })).toBe(sharp.behaviorHints.filename);
        // Among those that all have to be fetched it is still the one that they took.
        expect(pick([{ ...fast, name: '[RD download] 1080p' }, slow], { chosen })).toBe(slow.behaviorHints.filename);
    });

    test('is not one that stopped a while ago', () => {
        expect(nameOf(chooseForEpisode([addon('a', right, web)], wish(5, { isBroken: (stream) => stream === right })))).toBe(web.behaviorHints.filename);
    });

    test('follows the order of the add-ons for whoever wants that, but not to another episode', () => {
        expect(nameOf(chooseForEpisode([addon('a', other, small), addon('b', right)], wish(5, { ranking: null })))).toBe(small.behaviorHints.filename);
        expect(nameOf(chooseForEpisode([addon('a', other), addon('b', right)], wish(5, { ranking: null })))).toBe(right.behaviorHints.filename);
        const chosen = take(file('Show.S01E04.The.Long.Night.1080p.BluRay.x265-GRP.mkv'), 'b');
        expect(nameOf(chooseForEpisode([addon('a', small), addon('b', right)], wish(5, { ranking: null, chosen })))).toBe(right.behaviorHints.filename);
    });
});

describe('the link that the core has for the next episode', () => {
    const known = (stream, more) => isSafe(stream, { transportUrl: 'https://a', manifest: { id: 'a' } }, wish(5, more));

    test('is used at once only when it says that it is the right one', () => {
        expect(known(right)).toBe(true);
        expect(known(other)).toBe(false);
        expect(known(wrong)).toBe(false);
        expect(known(right, { chosen: take(small, 'a') })).toBe(false);
        expect(known(right, { chosen: take(right, 'a') })).toBe(true);
    });
});

describe('the play button of an episode', () => {
    const press = (resources, more, choice) => {
        const { video, videos, chosen } = wish(5, choice);
        const { stream, waits } = chooseSource(resources, {
            saved: null, savedAddon: null, hasSavedLink: false, isLate: false, ranking: BEST, isRankingLate: false, isBroken: () => false,
            scales: weigh(resources, { video, videos, chosen }), ...more,
        });
        return waits ? 'waits' : stream?.behaviorHints.filename ?? 'nothing';
    };
    const chosen = take(file('Show.S01E04.The.Long.Night.1080p.BluRay.x265-GRP.mkv'), 'b');

    test('does not take a file at once that others can still tell more about', () => {
        expect(press([addon('a', wrong), loading('b')])).toBe('waits');
        expect(press([addon('a', wrong), loading('b')], { isRankingLate: true })).toBe(wrong.behaviorHints.filename);
        const sure = file('Show.S01E05.Coffee.and.Bread.2160p.WEB-X.mkv', '4K');
        expect(press([addon('a', sure), loading('b')])).toBe(sure.behaviorHints.filename);
    });

    test('gives the add-on that the person took from the time to answer', () => {
        expect(press([addon('a', web), loading('b')], { isRankingLate: true }, { chosen })).toBe('waits');
        expect(press([addon('a', web), loading('b')], { isRankingLate: true, isLate: true }, { chosen })).toBe(web.behaviorHints.filename);
        expect(press([addon('a', web), loading('b')], { isRankingLate: true, ranking: null }, { chosen })).toBe('waits');
        // It is there, and nobody else has to be waited for.
        expect(press([loading('a'), addon('b', right)], {}, { chosen })).toBe(right.behaviorHints.filename);
    });

    test('does not go on with the source of an episode before it when that is another episode here', () => {
        const last = { ...other, lastUsed: true };
        expect(press([addon('a', last, web)])).toBe(web.behaviorHints.filename);
        expect(press([addon('a', { ...web, lastUsed: true }, right)])).toBe(web.behaviorHints.filename);
        // The person took another one since.
        expect(press([addon('a', { ...small, lastUsed: true }), addon('b', right)], {}, { chosen })).toBe(right.behaviorHints.filename);
    });

    test('goes on with the source of the episode before it when that is right here', () => {
        const sharp = file('Show.S01E05.Coffee.and.Bread.2160p.WEB-X.mkv', '4K');
        expect(press([addon('a', sharp, { ...web, lastUsed: true })])).toBe(web.behaviorHints.filename);
    });

    test('goes back to what the person took when an episode in between had only something else', () => {
        const between = file('Show.S01E05.Coffee.and.Bread.1080p.BluRay.x265-OTHER.mkv');
        const chosen = take(web, 'a');
        expect(press([addon('a', { ...between, lastUsed: true }, web)], {}, { chosen })).toBe(web.behaviorHints.filename);
        expect(press([addon('a', between, web)], { saved: between, savedAddon: 'https://a/manifest.json', isStarted: false }, { chosen })).toBe(web.behaviorHints.filename);
        // Somebody is in the middle of this one.
        expect(press([addon('a', between, web)], { saved: between, savedAddon: 'https://a/manifest.json', isStarted: true }, { chosen })).toBe(between.behaviorHints.filename);
    });

    test('waits a little while another add-on can show that the series is counted in two ways', () => {
        const silent = file('Show S01E05.mkv');
        const left = { saved: silent, savedAddon: 'https://a/manifest.json', isStarted: false };
        for (const known of [left, {}]) {
            const stream = known === left ? silent : { ...silent, lastUsed: true };
            expect(press([addon('a', stream), loading('b')], known)).toBe('waits');
            expect(press([addon('a', stream), loading('b')], { ...known, isRankingLate: true })).toBe(silent.behaviorHints.filename);
        }
        // Whoever is in the middle of it waits for the same, until somebody has looked at the source.
        expect(press([addon('a', silent), loading('b')], { ...left, isStarted: true })).toBe('waits');
        expect(press([addon('a', silent), loading('b')], { ...left, isStarted: true, isRankingLate: true })).toBe(silent.behaviorHints.filename);
        expect(press([addon('a', silent), loading('b')], { ...left, isStarted: true, isChecked: true })).toBe(silent.behaviorHints.filename);
        // With the order of the add-ons, what the person took waits for the same.
        const chosen = take(silent, 'a');
        expect(press([addon('a', silent), loading('b')], { ranking: null }, { chosen })).toBe('waits');
        expect(press([addon('a', web), loading('b')], { ranking: null }, { chosen: take(web, 'a') })).toBe(web.behaviorHints.filename);
        expect(press([loading('a'), addon('b', web), addon('c')], { ranking: null }, { chosen: take(right, 'c') })).toBe('waits');
    });

    test('checks the link that the episode before it left behind', () => {
        const left = { saved: other, savedAddon: 'https://a/manifest.json', isStarted: false };
        expect(press([addon('a', other, web)], left)).toBe(web.behaviorHints.filename);
        expect(press([addon('a', small, web)], { ...left, saved: small })).toBe(small.behaviorHints.filename);
        expect(press([addon('a', small, right)], { ...left, saved: small }, { chosen: take(right, 'a') })).toBe(right.behaviorHints.filename);
    });

    test('follows the order of the add-ons, but not to what the person left', () => {
        const kept = take(file('Show.S01E04.The.Long.Night.1080p.BluRay.x265-GRP.mkv'), 'c', ['show # 1080p web dl h264 web']);
        expect(press([addon('a', web), addon('b', small)], { ranking: null }, { chosen: kept })).toBe(small.behaviorHints.filename);
        expect(press([addon('a', web)], { ranking: null }, { chosen: kept })).toBe(web.behaviorHints.filename);
    });

    describe('of which somebody has seen a part with another episode', () => {
        const begun = { saved: other, savedAddon: 'https://a/manifest.json', isStarted: true, hasSavedLink: true };
        const canGoOn = (resources, more) => {
            const { video, videos, chosen } = wish(5);
            return chooseSource(resources, {
                isLate: false, ranking: BEST, isRankingLate: false, isBroken: () => false, scales: weigh(resources, { video, videos, chosen }), ...begun, ...more,
            }).canGoOn;
        };

        test('takes the right one', () => {
            expect(press([addon('a', other, web)], begun)).toBe(web.behaviorHints.filename);
            expect(press([addon('a', { ...other, lastUsed: true }, web)], begun)).toBe(web.behaviorHints.filename);
            // The list does not even have the old one any more.
            expect(press([addon('a', small, web)], begun)).toBe(web.behaviorHints.filename);
            expect(canGoOn([addon('a', other, web)])).toBe(false);
            expect(canGoOn([addon('a', small, web)])).toBe(false);
        });

        test('takes the best that is right, and not the one that looks most like the wrong one', () => {
            const sharp = file('Show.S01E05.Coffee.and.Bread.2160p.WEB-X.mkv', '4K');
            expect(press([addon('a', other, web, sharp)], begun)).toBe(sharp.behaviorHints.filename);
            expect(press([addon('a', other, web, sharp, right)], begun, { chosen: take(right, 'a') })).toBe(right.behaviorHints.filename);
        });

        test('goes on when the person took it by hand', () => {
            expect(press([addon('a', other, web)], { ...begun, isChecked: true })).toBe(other.behaviorHints.filename);
            expect(canGoOn([addon('a', other, web)], { isChecked: true })).toBe(true);
            expect(canGoOn([loading('a')], { isChecked: true })).toBe(true);
        });

        test('takes the right one when what the person took is gone, and not another one like that', () => {
            const group = { bingeGroup: 'one' };
            const taken = file('Show.S01E05.The.Long.Night.Part.2.2160p.WEB-X.mkv', '4K', group);
            const like = file('Show.S01E05.The.Long.Night.Part.2.1080p.WEB-X.mkv', '1080p', group);
            const gone = { ...begun, saved: taken, isChecked: true };
            expect(press([addon('a', like, web)], { ...gone, hasSavedLink: false })).toBe(web.behaviorHints.filename);
            // Its own link still plays that very file.
            expect(press([addon('a', like, web)], gone)).toBe('nothing');
            expect(canGoOn([addon('a', like, web)], gone)).toBe(true);
        });

        test('takes what can be the right one before what is another episode for sure', () => {
            const maybe = file('Show S01E05.mkv');
            const two = file('Show.S01E05.The.Long.Night.Part.2.720p.WEB-Y.mkv', '720p');
            expect(press([addon('a', other, two, maybe)], begun)).toBe(maybe.behaviorHints.filename);
            expect(press([addon('a', other, two)], begun)).toBe(other.behaviorHints.filename);
        });

        test('goes on when nobody has the right one', () => {
            const website = { name: 'website', externalUrl: 'https://a.example' };
            expect(press([addon('a', other)], begun)).toBe(other.behaviorHints.filename);
            expect(press([addon('a', other, website)], begun)).toBe(other.behaviorHints.filename);
            expect(canGoOn([addon('a', other, website)])).toBe(true);
            // It can still come, but only for a moment.
            expect(press([addon('a', other), loading('b')], begun)).toBe('waits');
            expect(canGoOn([addon('a', other), loading('b')])).toBe(false);
            expect(press([addon('a', other), loading('b')], { ...begun, isRankingLate: true })).toBe(other.behaviorHints.filename);
            expect(canGoOn([addon('a', other), loading('b')], { isRankingLate: true })).toBe(true);
        });

        test('does not leave it for one that does not work', () => {
            const isBroken = (stream) => stream === web;
            expect(press([addon('a', other, web)], { ...begun, isBroken })).toBe(other.behaviorHints.filename);
        });

        test('goes on with the right one as always', () => {
            expect(press([addon('a', wrong, small, web)], { ...begun, saved: small })).toBe(small.behaviorHints.filename);
            expect(canGoOn([addon('a', small, web), loading('b')], { saved: small })).toBe(true);
        });
    });
});

describe('a source that stops in the middle of an episode', () => {
    const { chooseNext, chooseRight, judgeNext } = loadSource('src/routes/Player/newLink.ts');
    const usable = (stopped, ...rest) => judgeNext(stopped, ...rest).usable;
    const both = file('Show.S01E05-E06.Coffee.and.Bread.&.Old.Friends.1080p.mkv');
    const old = file('Show.S01E06.Old.Friends.1080p.WEB-X.mkv');

    test('is not replaced by a file where the same minute is another episode', () => {
        expect(usable(old, [both, other, file('Show.S01E06.Old.Friends.720p.mkv')], VIDEOS[5], VIDEOS).map(({ url }) => url)).toEqual(['https://film/Show.S01E06.Old.Friends.720p.mkv']);
        expect(usable(both, [both, old], VIDEOS[5], VIDEOS)).toHaveLength(2);
        expect(usable(file('Film.2020.mkv'), [other], null, [])).toHaveLength(1);
    });

    test('keeps its minute only for a file where that is the same moment', () => {
        const again = file('Show.S01E06.Old.Friends.720p.mkv');
        const coffee = file('Show.S01E06.Coffee.and.Bread.1080p.mkv');
        const compare = (stopped, next) => judgeNext(stopped, [coffee, old, again], VIDEOS[5], VIDEOS).compare(next);
        expect(compare(old, again)).toEqual({ keepsPlace: true, isRight: true, offersPlace: true, isJudged: true, note: null });
        // The minute of another episode is worth nothing.
        expect(compare(coffee, again)).toEqual({ keepsPlace: false, isRight: true, offersPlace: false, isJudged: true, note: null });
        expect(compare(coffee, coffee)).toEqual({ keepsPlace: true, isRight: false, offersPlace: false, isJudged: true, note: 'other' });
        // Nobody can say it of a film, and nobody asks.
        expect(judgeNext(file('Film.2020.mkv'), [], null, []).compare(file('Film.2020.720p.mkv'))).toEqual({ keepsPlace: true, isRight: false, offersPlace: true, isJudged: false, note: null });
    });

    test('gives its place to the right one, when it can be another episode itself', () => {
        const right = (...all) => judgeNext(...all).right;
        const again = file('Show.S01E06.Old.Friends.720p.mkv');
        const coffee = file('Show.S01E06.Coffee.and.Bread.1080p.mkv');
        const more = file('Show.S01E06.Coffee.and.Bread.1080p.WEB-X.mkv');
        expect(right(coffee, [more, again], VIDEOS[5], VIDEOS)).toEqual([again]);
        expect(right(old, [more, again], VIDEOS[5], VIDEOS)).toEqual([]);
        expect(right(file('Film.2020.mkv'), [again], null, [])).toEqual([]);
    });

    test('gives its place to the right one also when that has the better picture', () => {
        const how = { canBeOld: false, tried: [] };
        const coffee = file('Show.S01E06.Coffee.and.Bread.720p.mkv', '720p');
        const more = file('Show.S01E06.Coffee.and.Bread.720p.WEB-X.mkv', '720p');
        const sharp = file('Show.S01E06.Old.Friends.1080p.mkv');
        const { right, usable } = judgeNext(coffee, [more, sharp], VIDEOS[5], VIDEOS);
        expect(chooseNext(coffee, usable, how)).toBe(more);
        expect(chooseRight(coffee, right, how)).toBe(sharp);
        // After so many that stopped, the sources are not what is wrong.
        expect(chooseRight(coffee, right, { ...how, tried: ['a', 'b'] })).toBe(null);
        expect(chooseRight(coffee, [], how)).toBe(null);
    });

    test('gives its place to the right one also when that is longer', () => {
        const how = { canBeOld: true, tried: [] };
        const coffee = { ...file('Show.S01E06.Coffee.and.Bread.1080p.mkv'), description: '1080p 2 GB 21m' };
        const more = { ...file('Show.S01E06.Coffee.and.Bread.1080p.WEB-X.mkv'), description: '1080p 2 GB 21m' };
        const long = { ...file('Show.S01E06.Old.Friends.1080p.mkv'), description: '1080p 2 GB 28m' };
        const { right, usable } = judgeNext(coffee, [more, long], VIDEOS[5], VIDEOS);
        expect(chooseNext(coffee, usable, how)).toBe(more);
        expect(chooseRight(coffee, right, how)).toBe(long);
    });

    test('is judged with all that the add-on has, also with what cannot follow it', () => {
        const silent = (name) => ({ ...file(`${name}.mkv`), behaviorHints: { filename: `Show S01E06 ${name}.mkv` } });
        const [stopped, next] = [silent('1080p A'), silent('1080p B')];
        const proof = file('Show.S01E06.Coffee.and.Bread.1080p.mkv');
        const good = file('Show.S01E06.Old.Friends.720p.mkv', '720p');
        const { right, usable } = judgeNext(stopped, [next, proof, good], VIDEOS[5], VIDEOS);
        expect(usable).not.toContain(proof);
        expect(right).toEqual([good]);
    });
});

describe('asking for the next episode', () => {
    const { fetch } = global;
    afterEach(() => {
        global.fetch = fetch;
    });

    test('begins in the last minutes', () => {
        const MINUTE = 60 * 1000;
        expect(isTimeToChoose({ time: 34 * MINUTE, duration: 40 * MINUTE })).toBe(false);
        expect(isTimeToChoose({ time: 36 * MINUTE, duration: 40 * MINUTE })).toBe(true);
        expect(isTimeToChoose({ time: null, duration: 40 * MINUTE })).toBe(false);
        expect(isTimeToChoose({ time: 0, duration: 0 })).toBe(false);
    });

    test('asks only the add-ons that have sources for it, and one that fails takes nothing from the others', async () => {
        const manifest = { types: ['series'], resources: ['stream'], idPrefixes: ['tt'] };
        const asked = [];
        global.fetch = async (url) => {
            asked.push(url);
            if (url.includes('bad')) throw new Error('gone');
            return { ok: true, json: async () => ({ streams: [{ title: 'old words', url: 'https://film/a' }] }) };
        };
        const addons = [
            { transportUrl: 'https://good.example/manifest.json', manifest: { id: 'good', ...manifest } },
            { transportUrl: 'https://bad.example/manifest.json', manifest: { id: 'bad', ...manifest } },
            { transportUrl: 'https://films.example/manifest.json', manifest: { id: 'films', ...manifest, resources: ['meta'] } },
        ];
        const resources = await askForEpisode(addons, 'series', 'tt1:1:5', new AbortController().signal);
        expect(asked).toEqual(['https://good.example/stream/series/tt1%3A1%3A5.json', 'https://bad.example/stream/series/tt1%3A1%3A5.json']);
        // The core takes only one of the two names.
        expect(resources.map(({ content }) => content.content)).toEqual([[{ description: 'old words', url: 'https://film/a' }], []]);
    });

    test('opens the player where the core would', () => {
        expect(getPlayerLink('a/b', 'https://a/manifest.json', { metaTransportUrl: 'https://m/manifest.json', type: 'series', id: 'tt1', videoId: 'tt1:1:5' }))
            .toBe('#/player/a%2Fb/https%3A%2F%2Fa%2Fmanifest.json/https%3A%2F%2Fm%2Fmanifest.json/series/tt1/tt1%3A1%3A5');
    });
});
