// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it, jest */

const timing = require('@stremio/stremio-video/src/withHTMLSubtitles/subtitlesTiming');
const loadSource = require('./loadSource');

const { default: loadCues, parseCues } = loadSource('src/common/SubtitleSync/loadCues.ts');

describe('the lines that are sent to the sync', () => {
    it('reads SRT, also with Windows line ends', () => {
        expect(parseCues('1\r\n00:00:01,500 --> 00:00:03,000\r\nمرحبا\r\n\r\n2\r\n01:00:04,000 --> 01:00:05,250\r\nHi\r\n')).toEqual([[1.5, 3, 5], [3604, 3605.25, 2]]);
    });

    it('reads WebVTT without hours', () => {
        expect(parseCues('WEBVTT\n\n01:02.500 --> 01:04.000 align:start\nHi\n')).toEqual([[62.5, 64, 2]]);
    });

    it('reads ASS', () => {
        expect(parseCues('[Events]\nDialogue: 0,0:00:01.50,0:00:03.25,Default,,0,0,0,,{\\i1}Hi, you\n')).toEqual([[1.5, 3.25, 6]]);
    });

    it('takes no drawing of ASS for talk', () => {
        const line = (time, words) => `Dialogue: 0,0:00:0${time}.00,0:00:0${time}.90,Default,,0,0,0,,${words}\n`;
        const text = line(1, '{\\an7\\pos(0,0)\\p1}m 0 0 l 100 0 100 50{\\c&HFFFFFF&}l 0 50{\\p0}') + line(2, '{\\pos(10,20)}Hello') + line(3, '{\\p1}m 0 0 l 5 5{\\p0}Hi');
        expect(parseCues(text)).toEqual([[2, 2.9, 5], [3, 3.9, 2]]);
    });

    it('leaves out what nobody says in the brackets of the east too', () => {
        expect(parseCues('00:01.000 --> 00:02.000\n（ドアが開く）【音楽】はい\n')).toEqual([[1, 2, 2]]);
    });

    it('leaves out what nobody says', () => {
        const lines = ['[door opens]', '♪ ♪', '(sighs)', 'www.example.com', '{\\an8}', 'Hello'];
        const text = lines.map((line, index) => `${index + 1}\n00:00:0${index},000 --> 00:00:0${index},900\n${line}\n`).join('\n');
        expect(parseCues(text)).toEqual([[5, 5.9, 5]]);
    });

    const oneAfterTheOther = (lines) => lines.map((line, index) => `00:0${index}.000 --> 00:0${index}.990\n${line}\n`).join('\n');
    const letters = (lines) => parseCues(oneAfterTheOther(lines)).map((cue) => cue[2]);

    it('leaves out who made the subtitle', () => {
        const names = ['ترجمة: فلان', 'تـرجـمـة وتعديل فلان', 'تعديل التوقيت: فلان', 'Subtitles by Somebody', 'Synced and corrected by Somebody', 'Translated by Somebody'];
        expect(letters([...names, 'أهلاً'])).toEqual([5]);
        // Said by people in films.
        expect(letters(['Stand by me', 'I need a translation', 'لا تتأخر عن التوقيت'])).toEqual([9, 17, 16]);
    });

    it('leaves out a name that is typed out letter by letter', () => {
        expect(letters(['تـ', 'تـر', 'تـرج', 'تـرجـم', 'تـرجـمان', 'مرحبا'])).toEqual([5]);
        // Lines that are the same, and lines that grow word by word, are talk.
        expect(letters(['No!', 'No!', 'No!', 'No!', 'No!'])).toEqual([3, 3, 3, 3, 3]);
        expect(letters(['Hello', 'Hello there', 'Hello there my', 'Hello there my old', 'Hello there my old friend'])).toHaveLength(5);
        expect(letters(['I', 'I a', 'I am'])).toHaveLength(3);
    });

    it('does not count what only stretches a word', () => {
        expect(letters(['مرحـــــبا'])).toEqual([5]);
    });
});

describe('the file of a subtitle', () => {
    const toBytes = (text) => Array.from(text, (letter) => letter.charCodeAt(0));

    it('reads the Arabic letters of old files', async () => {
        const hello = [0xE3, 0xD1, 0xCD, 0xC8, 0xC7];
        const credits = [0xCA, 0xD1, 0xCC, 0xE3, 0xC9, 0x3A, 0x20, 0xDD, 0xE1, 0xC7, 0xE4];
        const file = new Uint8Array([...toBytes('00:01.000 --> 00:02.000\n'), ...hello, ...toBytes('\n\n00:03.000 --> 00:04.000\n'), ...credits]);
        expect(await loadCues({ buffer: file.buffer })).toEqual([[1, 2, 5]]);
        // A dropped file and a track without a name of a language are the same.
        expect(await loadCues({ buffer: file.buffer, lang: 'local' })).toEqual([[1, 2, 5]]);
        expect(await loadCues({ buffer: file.buffer, lang: 'Track 1' })).toEqual([[1, 2, 5]]);
    });

    it('is asked for again after its server sent something else in its place', async () => {
        const answers = ['<html>Too busy</html>', '1\n00:00:01,000 --> 00:00:02,000\nHello there\n'];
        const bytes = (text) => { const { buffer, byteOffset, byteLength } = Buffer.from(text); return buffer.slice(byteOffset, byteOffset + byteLength); };
        const before = global.fetch;
        global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes(answers.shift()) }));
        try {
            await expect(loadCues({ url: 'https://subs.example/busy.srt' })).rejects.toThrow('no lines');
            await expect(loadCues({ url: 'https://subs.example/busy.srt' })).resolves.toHaveLength(1);
            await loadCues({ url: 'https://subs.example/busy.srt' });
            expect(global.fetch).toHaveBeenCalledTimes(2);
        } finally {
            global.fetch = before;
        }
    });

    it('says when nobody speaks in it', async () => {
        const file = new Uint8Array(toBytes('00:01.000 --> 00:02.000\n[door opens]\n'));
        await expect(loadCues({ buffer: file.buffer })).rejects.toThrow('no lines');
    });
});

describe('the new times of a subtitle', () => {
    const line = (startTime, endTime, text) => ({ startTime, endTime, text });
    const cuesByTime = (cues) => {
        const result = { times: [...new Set(cues.flatMap((cue) => [cue.startTime, cue.endTime]))].sort((a, b) => a - b) };
        result.times.forEach((time) => {
            result[time] = cues.filter((cue) => cue.startTime <= time && cue.endTime > time);
        });
        return result;
    };

    const timeCues = (cues, segments) => timing.createCues(cues).setTiming(segments, null);
    const timeASS = (text, segments) => timing.createASS(text).setTiming(segments, null);

    it('moves every part by its own offset', () => {
        const cues = [line(1000, 3000, 'a'), line(2000, 4000, 'b'), line(60000, 61000, 'c')];
        const segments = [{ from: 0, rate: 1, offset: 2 }, { from: 45, rate: 1, offset: -5 }];
        expect(timeCues(cuesByTime(cues), segments))
            .toEqual(cuesByTime([line(3000, 5000, 'a'), line(4000, 6000, 'b'), line(55000, 56000, 'c')]));
    });

    it('shows a scene twice when the video does, and leaves out what the video does not have', () => {
        const cues = [line(100000, 102000, 'a'), line(400000, 401000, 'b')];
        // The video starts with a minute from the middle of the film.
        expect(timeCues(cuesByTime(cues), [{ from: 0, rate: 1, offset: -380 }, { from: 60, rate: 1, offset: 40 }]))
            .toEqual(cuesByTime([line(20000, 21000, 'b'), line(140000, 142000, 'a'), line(440000, 441000, 'b')]));
        // It has nothing of what the subtitle says from 90 to 200 seconds.
        expect(timeCues(cuesByTime(cues), [{ from: 0, rate: 1, offset: 0 }, { from: 90, rate: 1, offset: -110 }]))
            .toEqual(cuesByTime([line(290000, 291000, 'b')]));
    });

    it('shows a line that is right on the border of two parts once', () => {
        const cues = [line(58000, 62000, 'a'), line(70000, 72000, 'b')];
        expect(timeCues(cuesByTime(cues), [{ from: 0, rate: 1, offset: 0 }, { from: 60, rate: 1, offset: -10 }]))
            .toEqual(cuesByTime([line(58000, 60000, 'a'), line(60000, 62000, 'b')]));
    });

    it('changes the speed and drops what is before the start', () => {
        const cues = [line(1000, 2000, 'a'), line(100000, 102000, 'b')];
        expect(timeCues(cuesByTime(cues), [{ from: 0, rate: 1.04, offset: -3 }]))
            .toEqual(cuesByTime([line(101000, 103080, 'b')]));
    });

    it('changes only the times of ASS', () => {
        const text = 'Format: Layer, Start, End\r\nDialogue: 0,0:00:01.50,0:00:03.25,Main,,0,0,0,,at 0:00:01.50, yes\r\n';
        expect(timeASS(text, [{ from: 0, rate: 1, offset: 3600 }]))
            .toBe('Format: Layer, Start, End\r\nDialogue: 0,1:00:01.50,1:00:03.25,Main,,0,0,0,,at 0:00:01.50, yes\r\n');
    });

    it('writes a line of ASS for every time it is shown', () => {
        const text = 'Dialogue: 0,0:00:10.00,0:00:11.00,Main,,0,0,0,,a, b\nDialogue: 0,0:05:00.00,0:05:01.00,Main,,0,0,0,,c';
        expect(timeASS(text, [{ from: 0, rate: 1, offset: -290 }, { from: 30, rate: 1, offset: 30 }]))
            .toBe('Dialogue: 0,0:00:40.00,0:00:41.00,Main,,0,0,0,,a, b\nDialogue: 0,0:00:10.00,0:00:11.00,Main,,0,0,0,,c\nDialogue: 0,0:05:30.00,0:05:31.00,Main,,0,0,0,,c');
    });

    it('leaves out the lines of ASS that the video does not have, and starts none before zero', () => {
        const text = 'Dialogue: 0,0:00:01.00,0:00:04.00,Main,,0,0,0,,a\nDialogue: 0,0:01:05.00,0:01:06.00,Main,,0,0,0,,b\nDialogue: 0,0:01:10.00,0:01:12.00,Main,,0,0,0,,c';
        expect(timeASS(text, [{ from: 0, rate: 1, offset: -2 }, { from: 60, rate: 1, offset: -10 }]))
            .toBe('Dialogue: 0,0:00:00.00,0:00:02.00,Main,,0,0,0,,a\nDialogue: 0,0:01:00.00,0:01:02.00,Main,,0,0,0,,c');
    });

    it('does nothing without a timing', () => {
        const cues = cuesByTime([line(1000, 2000, 'a')]);
        expect(timeCues(cues, undefined)).toEqual(cues);
        expect(timeASS('text', [])).toBe('text');
    });

    // Lines of two seconds, three seconds apart, and the times at which each of them is shown.
    const talk = Array.from({ length: 200 }, (_, index) => line(index * 3000 + 1000, index * 3000 + 3000, `${index}`));
    const shown = (result) => {
        const all = Object.values(result).flat().filter((cue) => cue.text !== undefined);
        const times = {};
        new Set(all).forEach(({ text, startTime, endTime }) => (times[text] ??= []).push([startTime, endTime]));
        return times;
    };

    it.each([0.3, -0.3, 0.9, -0.9, 1.2, -1.2, 2.6, -2.6, 6])('shows every line once and in order around a step of %s seconds', (step) => {
        for (const from of [300, 300.7, 301.4, 302.2]) {
            const times = shown(timeCues(cuesByTime(talk), [{ from: 0, rate: 1, offset: 0 }, { from, rate: 1, offset: step }]));
            expect(Object.keys(times)).toHaveLength(talk.length);
            const starts = talk.map(({ text }) => times[text]);
            expect(starts.every((all) => all.length === 1)).toBe(true);
            const inOrder = starts.map(([time]) => time);
            inOrder.slice(1).forEach(([start], index) => expect(inOrder[index][1]).toBeLessThanOrEqual(start));
            expect(inOrder.every(([start, end]) => end - start >= 800)).toBe(true);
        }
    });

    it('never moves the line that somebody reads, and never shows one again that was just there', () => {
        const at = (offset, now, change) => {
            const cues = timing.createCues(cuesByTime(talk));
            cues.setTiming([{ from: 0, rate: 1, offset: 0 }], null);
            return shown(cues.setTiming([{ from: 0, rate: 1, offset }], now, change));
        };
        // Line 100 is there from 301 to 303 seconds.
        for (const offset of [0.4, -0.4, 1.5, -1.5]) {
            const times = at(offset, 302000);
            expect(times[100]).toEqual([[301000, 303000]]);
            expect(times[110]).toEqual([[331000 + offset * 1000, 333000 + offset * 1000]]);
            // The next one waits until it was read.
            expect(times[101][0][0]).toBe(Math.max(303000, 304000 + offset * 1000));
            // Who goes back sees the new times, also right after it.
            for (const index of [20, 99]) {
                const start = index * 3000 + 1000 + offset * 1000;
                expect(times[index]).toEqual([[start, start + 2000]]);
            }
        }
        // It went a moment ago, and with its new time it would come once more.
        expect(at(1.5, 300500)[99]).toEqual([[298000, 300000]]);
        // What was set by hand goes into the timing, so on screen everything stays where it was.
        const taken = at(0.8, 302000, -800);
        expect(taken[100]).toEqual([[301800, 303800]]);
        expect(taken[101]).toEqual([[304800, 306800]]);
        // At a wrong place it was not the right line anyway.
        expect(at(20, 302000)[100]).toEqual([[321000, 323000]]);
    });

    it('gives a line that was said while another one was read its turn, and never lets it flash', () => {
        const cues = [line(300000, 302000, 'a'), line(302100, 303300, 'b'), line(304000, 306000, 'c')];
        const at = (offset) => {
            const all = timing.createCues(cuesByTime(cues));
            all.setTiming(null, null);
            return shown(all.setTiming([{ from: 0, rate: 1, offset }], 301500));
        };
        // With its new time b would be there together with a for half a second.
        expect(at(-1.3)).toEqual({ a: [[300000, 302000]], b: [[302000, 302800]], c: [[302800, 304700]] });
        // Here it would be over before anybody saw it.
        expect(at(-1.9)).toEqual({ a: [[300000, 302000]], b: [[302000, 302800]], c: [[302800, 304100]] });
        // What went away with a scene does not come back.
        const all = timing.createCues(cuesByTime(cues));
        all.setTiming(null, null);
        const times = shown(all.setTiming([{ from: 0, rate: 1, offset: 0.1 }, { from: 301.9, rate: 1, offset: -60 }], 301500));
        expect(times.b).toBeUndefined();
    });

    it('gives a line its turn also when the timing changes while nobody reads anything', () => {
        const cues = [line(10000, 12000, 'a'), line(13000, 14000, 'b'), line(14200, 16000, 'c')];
        const at = (offset, now) => {
            const all = timing.createCues(cuesByTime(cues));
            all.setTiming(null, null);
            return shown(all.setTiming([{ from: 0, rate: 1, offset }], now));
        };
        // It would have been there from 11.5 to 12.5 seconds.
        expect(at(-1.5, 12800)).toEqual({ a: [[8500, 10500]], b: [[12800, 13600]], c: [[13600, 14500]] });
        // There would be only a moment left of it.
        expect(at(-1.5, 12100).b).toEqual([[12100, 12900]]);
        // Two that are said together come together, and the next one waits for both.
        const both = timing.createCues(cuesByTime([line(10000, 12000, 'a'), line(13000, 14000, 'b'), line(13000, 14000, 'c'), line(14100, 16000, 'd')]));
        both.setTiming(null, null);
        expect(shown(both.setTiming([{ from: 0, rate: 1, offset: -1.5 }], 12800))).toEqual({ a: [[8500, 10500]], b: [[12800, 13600]], c: [[12800, 13600]], d: [[13600, 14500]] });
        // One with enough left keeps its new time, also for who goes back to it.
        expect(at(-0.95, 12060).b).toEqual([[12050, 13050]]);
        // After a big move it was not the right line anyway.
        expect(at(-5, 12800).b).toEqual([[8000, 9000]]);
    });

    it('does not show a line of an ASS file again when its timing goes away', () => {
        const text = 'Dialogue: 0,0:00:10.00,0:00:11.00,Main,,0,0,0,,a\nDialogue: 0,0:00:20.00,0:00:21.00,Main,,0,0,0,,b';
        const ass = timing.createASS(text);
        ass.setTiming([{ from: 0, rate: 1, offset: -1 }], null);
        expect(ass.setTiming(null, 10200)).toBe(text.replace('0:00:10.00,0:00:11.00', '0:00:09.00,0:00:10.00'));
        expect(ass.setTiming(null, null)).toBe(text);
    });

    it('leaves the comments of an ASS file alone', () => {
        const text = 'Comment: 0,0:00:10.00,0:00:30.00,Main,,0,0,0,,note\nDialogue: 0,0:00:20.00,0:00:22.00,Main,,0,0,0,,b';
        expect(timing.createASS(text).setTiming([{ from: 0, rate: 1, offset: 5 }], null))
            .toBe('Comment: 0,0:00:10.00,0:00:30.00,Main,,0,0,0,,note\nDialogue: 0,0:00:25.00,0:00:27.00,Main,,0,0,0,,b');
    });

    it('never gives the player of the shell a time before the film', () => {
        const ass = timing.createASS('Dialogue: 0,0:00:00.50,0:00:03.00,Main,,0,0,0,,a');
        ass.setTiming([{ from: 0, rate: 1, offset: 0 }], null);
        // The delay goes from half a second early to half a second late, and the lines a second early.
        expect(ass.setTiming([{ from: 0, rate: 1, offset: -1 }], 2500, 1000)).toBe('Dialogue: 0,0:00:00.00,0:00:02.00,Main,,0,0,0,,a');
    });

    it('moves the lines of a very big ASS file at once', () => {
        const text = Array.from({ length: 40000 }, (_, index) => `Dialogue: 0,0:10:0${index % 10}.00,0:10:20.00,Main,,0,0,0,,${index}`).join('\n');
        const ass = timing.createASS(text);
        ass.setTiming([{ from: 0, rate: 1, offset: 0 }], null);
        const began = Date.now();
        ass.setTiming([{ from: 0, rate: 1, offset: 0.5 }], 610000);
        expect(Date.now() - began).toBeLessThan(3000);
    });

    it('keeps the line on screen in ASS too, in whatever order the file has them', () => {
        const text = 'Dialogue: 0,0:00:20.00,0:00:22.00,Main,,0,0,0,,b\nDialogue: 0,0:00:10.00,0:00:12.00,Main,,0,0,0,,a';
        const ass = timing.createASS(text);
        expect(ass.setTiming(null, null)).toBe(text);
        expect(ass.setTiming([{ from: 0, rate: 1, offset: 0.5 }], 11000))
            .toBe('Dialogue: 0,0:00:20.50,0:00:22.50,Main,,0,0,0,,b\nDialogue: 0,0:00:10.00,0:00:12.00,Main,,0,0,0,,a');
    });
});

describe('what the sync can read', () => {
    const { isReadable } = loadSource('src/routes/Player/subtitleSync.ts');

    it('reads links and torrents of the local server', () => {
        for (const address of ['https://download.example.com/film.mkv?token=1', 'http://192.0.2.10:8080/film.mkv', 'http://127.0.0.1:11470/abc/0']) {
            expect(isReadable(address)).toBe(true);
        }
    });

    it('reads files of this computer', () => {
        for (const address of ['file:///C:/My%20Films/film.mkv', 'D:\\Films\\film.mkv', 'c:/film.mkv']) {
            expect(isReadable(address)).toBe(true);
        }
    });

    it('leaves everything else alone', () => {
        for (const address of [null, '', 'file://server/share/film.mkv', '\\\\server\\share\\film.mkv', 'rtmp://example.com/live']) {
            expect(isReadable(address)).toBe(false);
        }
    });
});

describe('an old file', () => {
    const { loadLines } = loadSource('src/common/SubtitleSync/loadCues.ts');
    // «Привет» as it was written in Russia before UTF-8.
    const words = Uint8Array.from([0xCF, 0xF0, 0xE8, 0xE2, 0xE5, 0xF2]);
    const file = Buffer.concat([Buffer.from('1\r\n00:00:01,000 --> 00:00:02,000\r\n'), words, Buffer.from('\r\n')]);
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);

    it('is read in the letters of its language', async () => {
        expect((await loadLines({ buffer, lang: 'rus' }))[0].text).toBe('Привет');
        expect((await loadLines({ buffer, lang: 'ru' }))[0].text).toBe('Привет');
        expect((await loadLines({ buffer }))[0].text).not.toBe('Привет');
    });
});
