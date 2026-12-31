// Copyright (C) 2026 The Noir Authors

import { find } from '../languages';
import { readAll } from '../Sync/code';

// The start and the end of a line, in seconds, and how many letters are said in it.
export type Cue = [number, number, number];

// A line that somebody says, with its words as the viewer reads them.
export type SpokenLine = {
    start: number,
    end: number,
    text: string,
};

type Line = SpokenLine & {
    spoken: string,
};

type Source = {
    url?: string | null,
    fallbackUrl?: string | null,
    buffer?: ArrayBuffer,
    lang?: string | null,
};

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})\s*--+>\s*(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/;
const ASS_LINE = /^\s*Dialogue\s*:\s*[^,]*,\s*(\d+):(\d{1,2}):(\d{1,2})[.,](\d{1,3})\s*,\s*(\d+):(\d{1,2}):(\d{1,2})[.,](\d{1,3})\s*,(.*)$/i;
// Nobody says these: sounds, music and who made the subtitle. No pair looks past another opening of its own kind, so
// a line of nothing but openings is read once and not once for each of them.
const NOT_SPOKEN = /\{[^{}]*\}|<[^<>]*>|\[[^[\]]*\]|\([^()]*\)|（[^（）]*）|【[^【】]*】|[♪♫#*\-–—_.…\s]/g;
const CREDITS = /https?:|www\.|\.(?:com|org|net)\b|\b(?:subtitles?|subtitled|translat(?:ed|ion)|synced|corrected)\b.* by\b|ترجم[ةه]|(?:تعديل|ضبط) التوقيت/i;
// Arabic words are stretched with this, and it has no sound.
const STRETCH = /\u0640/g;
// What a subtitle file writes around the words. A style can stand in the middle of a word, and a break never does.
const BREAK = /\\[Nnh]|<br\s*\/?>/gi;
const STYLE = /\{[^{}]*\}|<[^<>]*>/g;
// A subtitle for the web writes some letters by their names.
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', lrm: '', rlm: '' };
const NAME = /&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]{2,4}));/gi;
// So many lines that grow by a letter or two are a name that is typed out, not talk.
const FEWEST_TYPED = 5;
const MOST_TYPED = 2;

// A style can also turn the words after it into a drawing, until another one ends that.
const STYLED = /\{([^{}]*)\}[^{]*/g;
const DRAWING = /\\p\d/g;

const withoutDrawings = (line: string): string => {
    let isDrawing = false;
    return line.replace(STYLED, (all: string, style: string) => {
        const last = style.match(DRAWING)?.pop();
        if (last !== undefined) isDrawing = last !== '\\p0';
        return isDrawing ? '' : all;
    });
};

const getLetter = (all: string, number?: string, hex?: string, name?: string): string => {
    const code = number !== undefined ? Number(number) : hex !== undefined ? parseInt(hex, 16) : null;
    if (code !== null) return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : all;
    return NAMED[name!.toLowerCase()] ?? all;
};

// The words as the viewer reads them.
const getText = (line: string): string => line
    .replace(BREAK, ' ')
    .replace(STYLE, '')
    .replace(NAME, getLetter)
    .replace(/\s+/g, ' ')
    .trim();

// How files were written before UTF-8, by the language. The player has the same list for what it shows.
const OLD_LETTERS: [string, string[]][] = [
    ['windows-1250', ['pol', 'ces', 'slk', 'hun', 'hrv', 'slv', 'ron', 'bos', 'sqi']],
    ['windows-1251', ['rus', 'ukr', 'bul', 'srp', 'mkd', 'bel']],
    ['windows-1253', ['ell']],
    ['windows-1254', ['tur']],
    ['windows-1255', ['heb']],
    ['windows-1256', ['ara', 'fas', 'urd']],
    ['windows-1257', ['est', 'lav', 'lit']],
    ['windows-1258', ['vie']],
    ['windows-874', ['tha']],
    ['gb18030', ['zho']],
    ['shift_jis', ['jpn']],
    ['euc-kr', ['kor']],
];

const decode = (buffer: ArrayBuffer | Uint8Array<ArrayBuffer>, lang?: string | null) => {
    const [first, second] = new Uint8Array(buffer);
    if (first === 0xFF && second === 0xFE) return new TextDecoder('utf-16le').decode(buffer);
    if (first === 0xFE && second === 0xFF) return new TextDecoder('utf-16be').decode(buffer);
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
        // Without a language, or with a name that is none, it is an Arabic one: that knows our credits.
        const code = (lang ? find(lang)?.[2] : null) ?? 'ara';
        const letters = OLD_LETTERS.find(([, codes]) => codes.includes(code))?.[0] ?? 'windows-1252';
        return new TextDecoder(letters).decode(buffer);
    }
};

export const NO_LINES = 'The subtitle has no lines';

const read = <Read>(text: string, parse: (text: string) => Read[]): Read[] => {
    const lines = parse(text);
    if (lines.length === 0) throw new Error(NO_LINES);
    return lines;
};

const toCue = (groups: (string | undefined)[]): [number, number] => {
    const toSeconds = ([hours, minutes, seconds, fraction]: (string | undefined)[]) => {
        return Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(`0.${fraction}`);
    };

    return [toSeconds(groups.slice(0, 4)), toSeconds(groups.slice(4, 8))];
};

const goesOnTyping = (line: Line, next: Line) => {
    const more = next.spoken.length - line.spoken.length;
    return more >= 0 && more <= MOST_TYPED && next.spoken.startsWith(line.spoken) && next.start - line.end < 0.2;
};

const withoutTyping = (lines: Line[]): Line[] => {
    const runs: Line[][] = [];
    for (const line of lines) {
        const run = runs[runs.length - 1];
        if (run && goesOnTyping(run[run.length - 1], line)) run.push(line);
        else runs.push([line]);
    }
    const isTyped = (run: Line[]) => run.length >= FEWEST_TYPED && run[run.length - 1].spoken.length > run[0].spoken.length;
    return runs.filter((run) => !isTyped(run)).flat();
};

const parse = (text: string): Line[] => {
    const found: Line[] = [];
    const add = ([start, end]: [number, number], content: string) => {
        const line = withoutDrawings(content).replace(STRETCH, '');
        const spoken = line.replace(NOT_SPOKEN, '');
        if (end > start && !CREDITS.test(line) && spoken.length > 0) {
            found.push({ start, end, spoken, text: getText(line) });
        }
    };

    const lines = text.split(/\r\n|\r|\n/);
    for (let index = 0; index < lines.length; index++) {
        const ass = ASS_LINE.exec(lines[index]);
        if (ass) {
            add(toCue(ass.slice(1, 9)), ass[9].split(',').slice(6).join(','));
            continue;
        }

        const time = TIME.exec(lines[index]);
        if (time) {
            const content: string[] = [];
            while (index + 1 < lines.length && lines[index + 1].trim() !== '') {
                content.push(lines[++index]);
            }
            add(toCue(time.slice(1, 9)), content.join(' '));
        }
    }

    found.sort((a, b) => a.start - b.start);
    return withoutTyping(found);
};

export const parseCues = (text: string): Cue[] => parse(text).map(({ start, end, spoken }) => [start, end, spoken.length]);

export const parseLines = (text: string): SpokenLine[] => parse(text)
    .filter(({ text }) => text !== '')
    .map(({ start, end, text }) => ({ start, end, text }));

// The sync, the check and Live Sync read the same files, and their servers are asked once.
const KEPT = 12;
const kept = new Map<string, Promise<string>>();

// The largest ones have fonts in them. More than this is something else.
const LARGEST = 24 * 1024 * 1024;

const download = (url: string, lang?: string | null, patience?: number): Promise<string> => {
    const known = kept.get(url);
    if (known) return known;
    const loading = (async () => {
        const response = await fetch(url, patience === undefined ? undefined : { signal: AbortSignal.timeout(patience) });
        if (!response.ok) throw new Error(`The subtitle server answered ${response.status}`);
        return decode(response.body ? await readAll(response.body, LARGEST) : await response.arrayBuffer(), lang);
    })();
    kept.set(url, loading);
    loading.catch(() => kept.get(url) === loading && kept.delete(url));
    if (kept.size > KEPT) kept.delete(Array.from(kept.keys())[0]);
    return loading;
};

const readFrom = async <Read>(url: string, parse: (text: string) => Read[], lang?: string | null, patience?: number): Promise<Read[]> => {
    const text = await download(url, lang, patience);
    try {
        return read(text, parse);
    } catch (error) {
        // A server in trouble can answer with a page that says so, and has the subtitle a moment later.
        kept.delete(url);
        throw error;
    }
};

const load = async <Read>({ url, fallbackUrl, buffer, lang }: Source, parse: (text: string) => Read[], patience?: number): Promise<Read[]> => {
    if (buffer instanceof ArrayBuffer) return read(decode(buffer, lang), parse);
    if (!url) throw new Error('The subtitle has no address');

    try {
        return await readFrom(url, parse, lang, patience);
    } catch (error) {
        // The first address is the server of the app, which cannot convert every format.
        if (!fallbackUrl) throw error;
        return readFrom(fallbackUrl, parse, lang, patience);
    }
};

// The patience is how long one server may take for it, in milliseconds.
const loadCues = (source: Source, patience?: number): Promise<Cue[]> => load(source, parseCues, patience);

// The same file with its words, for finding where something was said.
export const loadLines = (source: Source, patience?: number): Promise<SpokenLine[]> => load(source, parseLines, patience);

export default loadCues;
