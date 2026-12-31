// Copyright (C) 2026 The Noir Authors

import { readRelease } from '../releases';

// Every add-on says something else about its subtitles, each in its own way: a name of a file, a badge in the title, a
// mark that only it knows. Every fact is null when nobody said it, and null is neither good nor bad.
type Subtitle = {
    id: string,
    addonSubtitleId?: string | null,
    lang: string,
    label?: string | null,
    url?: string | null,
    fallbackUrl?: string | null,
    // What the add-on sent beyond the protocol, as texts.
    marks?: Record<string, string>,
};

type Family = 'disc' | 'web' | 'tv' | 'dvd' | 'cam';

type ReleaseFacts = {
    // The name of the file without what does not matter, so two ways to write it are the same.
    name: string | null,
    // Who made the release: "ADHD".
    group: string | null,
    // What it was made from. Within one family the timing is nearly always the same.
    family: Family | null,
    // Which web service it comes from: "NF".
    service: string | null,
    // Another cut of the film has other scenes: "extended".
    edition: string | null,
    season: number | null,
    episode: number | null,
};

type SubtitleFacts = ReleaseFacts & {
    // The name to show, when the add-on gave one.
    title: string | null,
    // The add-on found it by the content of the file, not by a name.
    byContent: boolean,
    // Made by the people who sell the film, or by somebody the site trusts.
    official: boolean,
    trusted: boolean,
    // A machine translated it.
    machine: boolean,
    // It also says the sounds, for who cannot hear them.
    hearing: boolean,
    // Only the lines in another language.
    forced: boolean,
    // One half of a film that came on two discs.
    half: boolean,
    // Not a subtitle: a tool, a notice, an offer.
    tool: boolean,
    // Pictures in a second, as whoever uploaded it wrote.
    fps: number | null,
    // The subtitles with the same mark have the same timing, in every language. Only the add-on knows what it stands for.
    timingGroup: string | null,
};

const FAMILIES: Record<string, Family> = {
    'CAM': 'cam', 'Screener': 'cam', 'BluRay Remux': 'disc', 'BluRay': 'disc', 'WEB-DL': 'web', 'WEBRip': 'web', 'WEB': 'web', 'HDTV': 'tv', 'DVD': 'dvd',
};

const EXTENSION = /\.(?:srt|ass|ssa|vtt|sub|idx|txt|smi|mkv|mp4|avi|m4v|ts|m2ts|mov|wmv|webm|zip|rar)$/i;
// Words about the subtitle at the end of its name: "Subs.EN-HI", ".ar", "_arabic".
const ABOUT_SUBTITLE = /(?:[ ._([-]+(?:subs?|subtitles?|en|eng|english|ar|ara|arabic|hi|sdh|cc|forced|utf-?8|retail|full|non-?hi)\b[\])]*)+$/i;
const SERVICES: [string, RegExp][] = [
    ['nf', /\b(?:nf|netflix)\b/i], ['amzn', /\b(?:amzn|amazon)\b/i], ['dsnp', /\b(?:dsnp|disney\+?)\b/i], ['max', /\b(?:hmax|HBO|MAX)\b/],
    ['atvp', /\b(?:atvp|appletv\+?)\b/i], ['hulu', /\bhulu\b/i], ['pcok', /\b(?:pcok|peacock)\b/i], ['pmtp', /\b(?:pmtp|paramount\+?)\b/i],
    ['it', /\bIT\b/], ['osn', /\bOSN\b/i], ['shahid', /\bshahid\b|شاهد/i],
];
const EDITIONS: [string, RegExp][] = [
    ['extended', /\bextended\b/i], ['director', /\bdirector'?s?[ ._-]*(?:cut|edition)\b/i], ['final', /\bfinal[ ._-]*cut\b/i],
    ['unrated', /\b(?:unrated|uncut)\b/i], ['theatrical', /\btheatrical\b/i], ['imax', /\bimax\b/i],
];
// "16x9" is the shape of a picture.
const EPISODE = /\bs(\d{1,2})[ ._-]*e(\d{1,3})\b|\b(?!(?:16|21|4)x[39]\b)(\d{1,2})x(\d{1,3})\b|\bseason[ ._-]*(\d{1,2})[ ._,-]*ep(?:isode)?[ ._-]*(\d{1,3})\b|موسم[ ._-]*(\d{1,2})[ ._,-]*(?:ال)?حلقة[ ._-]*(\d{1,3})/i;
const SEASON = /\bs(?:eason[ ._-]*)?(\d{1,2})\b(?![ ._-]*e\d)/i;
// "CD1" and "1of2". "Part I" is the name of a film.
const HALF = /\b(?:cd|disc|disk|dvd)[ ._-]?[1-6]\b(?![ ._-]*(?:\/|of)[ ._-]*1\b)|\b[1-6][ ._-]?(?:of|\/)[ ._-]?[2-6]\b/i;
const FORCED = /\bforced\b|\bnon[ ._-]*eng(?:lish)?\b|\bforeign[ ._-]*parts\b|\bsigns?(?:[ ._&-]*(?:and[ ._-]*)?songs?)?[ ._-]*only\b/i;
const NOT_HEARING = /\bnon?[ ._-]*(?:hi|sdh|cc)\b|\bwithout[ ._-]*(?:hi|sdh)\b/i;
const HEARING = /\b(?:sdh|hearing[ ._-]*impaired|closed[ ._-]*captions?)\b/i;
// "Hi" is also a word in the name of a film.
const HEARING_SIGN = /(?:^|[\s._([-])(?:HI|CC)(?=$|[\s._)\]-])|[ ._-](?:en|eng|ar|ara)[._-]hi\b/;
const MACHINE = /[([]\s*ai\s*[)\]]|\bai[ ._-]*(?:translat|generat|subtitle|sub\b)|\bmachine[ ._-]*translat|\b(?:auto|google)[ ._-]*translat|\b(?:deepl|chatgpt|openai)\b|(?:\b(?:by|via|using)\s+|[([|·•]\s*)(?:gemini|google|claude)\b|\bsubtitle[ ._-]?cat\b|ذكاء (?:ا|إ)?صطناعي|ترجمة (?:آ|ا)لية|ترجمة (?:جوجل|قوقل|غوغل)|مترجم (?:آ|ا)لي/i;
const OFFICIAL = /\b(?:retail|official|untouched)\b|ترجمة (?:رسمية|(?:أ|ا)صلية|مستخرجة|مسحوبة|نتفليكس|نتفلكس|ديزني|شاهد)|(?:رسمية|مستخرجة|مسحوبة) من/i;
// An id of a tool of an add-on. Opening one of these can start paid work for the viewer.
const TOOL_ID = /^(?:translate|learn|xsync|auto|xembed|smdb|sub_toolbox|toolbox|error|notice|info|quota|help|settings|configure|upload|update)(?:[_:-]|$)/i;
const TOOL_WORDS = /\b(?:api[ ._-]?key|quota|rate[ ._-]?limit(?:ed)?|sub[ ._-]?toolbox|click (?:here|to)|sign[ ._-]?in|log[ ._-]?in|subscribe|upgrade to|no subtitles? found|not configured|make (?:arabic|english)|translate (?:to|now|with))\b|https?:\/\/|لا توجد ترجم|مفتاح (?:api|الواجهة|الخدمة)|(?:أدخل|ادخل) (?:ال)?مفتاح|اضغط/i;
const TRUE = /^(?:true|1|yes)$/i;

// The release stands after the year or the episode, and before it is the name of the film: "Uncut Gems", "Forced
// Vengeance". What stands in brackets there is no name.
const AFTER_NAME = /(?<=[^\s._([-][ ._([-]+)(?:(?:19|20)\d{2}(?![\dp])|s\d{1,2}[ ._-]*e\d{1,3}\b|\d{1,2}x\d{2,3}\b)/i;
const BADGES = /\[[^[\]]*\]|\([^()]*\)/g;
const withoutName = (text: string) => text.split(/[|•·\n]/).map((part) => {
    const at = AFTER_NAME.exec(part)?.index;
    return at === undefined ? part : `${(part.slice(0, at).match(BADGES) ?? []).join(' ')} ${part.slice(at)}`;
}).join('\n');

// No name is longer, and a longer text would only take time.
const LONGEST = 1000;
const ARABIC_DIGIT = /[٠-٩]/g;
const toKnown = (text: string) => text.slice(0, LONGEST).replace(ARABIC_DIGIT, (digit) => String(digit.charCodeAt(0) - 0x660));

const PLAIN = /[^\p{L}\p{N}]+/gu;
const toPlain = (text: string) => text.toLowerCase().replace(PLAIN, ' ').trim();
const withoutExtension = (text: string) => text.trim().replace(EXTENSION, '');
const find = <Found>(all: [Found, RegExp][], text: string): Found | null => all.find(([, pattern]) => pattern.test(text))?.[0] ?? null;

// The last word after a line, or between brackets. A word that says something else is no group.
const NO_GROUP = /^(?:\d+|dl|rip|ray|hd|x26[45]|h26[45]|hevc|avc|dts|aac|ac3|\d{3,4}p|en|eng|ar|ara|arabic|english|hi|sdh|web|subs?|forced|cd\d|xvid|divx)$/i;
const readGroup = (name: string): string | null => {
    const found = /[-~]([a-z0-9][a-z0-9.]{1,20})(?:\[[^\]]*\])?$/i.exec(name)?.[1] ?? /\[([a-z0-9][a-z0-9 .-]{1,20})\]$/i.exec(name)?.[1];
    return found === undefined || NO_GROUP.test(found) ? null : found.toLowerCase();
};

const readNumbers = (text: string): Pick<ReleaseFacts, 'season' | 'episode'> => {
    const found = EPISODE.exec(text);
    if (found) {
        const [season, episode] = found.slice(1).filter((number) => number !== undefined);
        return { season: Number(season), episode: Number(episode) };
    }
    const season = SEASON.exec(text)?.[1];
    return { season: season === undefined ? null : Number(season), episode: null };
};

// What the name of a file says. More than one name is one of the same file.
export const readName = (names: (string | null | undefined)[]): ReleaseFacts => {
    const known = names.filter((name): name is string => typeof name === 'string' && name.trim() !== '').map(toKnown).map(withoutExtension);
    // A name that says more is the better one: "GodFather" says nothing.
    const bare = known.map((name) => name.replace(ABOUT_SUBTITLE, ''));
    const all = known.join('\n');
    const spaced = all.replace(/_/g, ' ');
    const about = withoutName(spaced);
    const release = readRelease(about);
    const group = bare.map(readGroup).find((group) => group !== null) ?? null;
    const longest = bare.reduce<string | null>((best, name) => best === null || name.length > best.length ? name : best, null);
    return {
        name: longest === null ? null : toPlain(longest) || null,
        group,
        family: release === null ? null : FAMILIES[release] ?? null,
        service: find(SERVICES, about),
        edition: find(EDITIONS, about),
        ...readNumbers(spaced),
    };
};

// Every dot is a space there, but not the ones in "5.1", "23.976" and "H.264".
const DOT = /\.(?!(?<=\d\.)[0-2](?!\d)|(?<=\b\d\d\.)\d{3}\b|(?<=\b[hx]\.)26\d)/gi;
// Some write a name with dots and end it with words: "Film.2006.UHD.BluRay.Remux[Ben The Men]".
const withoutDots = (word: string) => (word.match(/[^.]\.(?=[^.])/g)?.length ?? 0) > 2 ? word.replace(DOT, ' ') : word;
const YEARS = /^(?:(?:19|20)\d{2}\b[)\]]?[ .-]*)+/;

// The part of a name that is not the same for all subtitles of a film: "Charade.1963.720p.BluRay" is "720p BluRay". A
// name without such a part stays whole.
export const nameRelease = (title: string) => title.slice(0, LONGEST).split(/[|•·\n]/).map((part) => {
    const isFileName = !withoutExtension(part).includes(' ');
    const name = withoutExtension(part).replace(/_/g, ' ');
    const at = AFTER_NAME.exec(name)?.index;
    const readable = (text: string) => (isFileName ? text.replace(DOT, ' ') : text.replace(/\S+/g, withoutDots)).replace(/\s+/g, ' ').trim();
    if (at === undefined) return readable(name);
    const badges: string[] = name.slice(0, at).match(BADGES) ?? [];
    const release = readable(badges.concat(name.slice(at).replace(YEARS, '')).join(' '));
    return release === '' ? readable(name) : release;
}).filter((part) => part !== '').join(' · ');

const FILE_NAMES = ['subtitleFileName', 'fileName', 'filename', 'SubFileName', 'file_name'];
const RELEASE_NAMES = ['movieReleaseName', 'releaseName', 'release_name', 'release', 'title', 'name'];

const readFps = (marks: Record<string, string>): number | null => {
    const fps = marks.fpsMilli !== undefined ? Number(marks.fpsMilli) / 1000 : Number(marks.fps ?? marks.framerate ?? NaN);
    return Number.isFinite(fps) && fps >= 20 && fps <= 61 ? fps : null;
};

const readSubtitle = ({ addonSubtitleId, lang, label: written, url, fallbackUrl, marks = {} }: Subtitle): SubtitleFacts => {
    const id = addonSubtitleId ?? '';
    // One without a label gets its address there.
    const label = written?.includes('://') ? null : written;
    const isTrue = (...keys: string[]) => keys.some((key) => TRUE.test(marks[key] ?? ''));
    const pick = (keys: string[]) => keys.map((key) => marks[key]).filter((mark): mark is string => mark !== undefined);
    const files = pick(FILE_NAMES);
    // Some add-ons write the name of the release only in the id: "v3+|123|Film.2019.BluRay-ADHD".
    const inId = /[ .|_-](?:19|20)\d{2}\b|\d{3,4}p|s\d\de\d\d/i.test(id) ? id.split('|').slice(-1) : [];
    const names = [...files, ...pick(RELEASE_NAMES), ...(marks.releases?.split(' | ').slice(0, 1) ?? []), ...(label ? [label] : []), ...inId];
    const facts = readName(names);
    // Some write it next to the language: "English (Forced)".
    const words = withoutName(names.concat(lang ?? '').map(toKnown).join('\n').replace(/_/g, ' '));
    const given = marks.releaseGroup?.toLowerCase();
    const address = `${url ?? ''} ${fallbackUrl ?? ''}`;
    return {
        ...facts,
        group: given && !NO_GROUP.test(given) ? given : facts.group,
        title: (pick(RELEASE_NAMES)[0] ?? files[0] ?? label ?? inId[0] ?? null)?.trim() || null,
        byContent: marks.m === 'h' || isTrue('moviehash_match', 'hashMatch', 'isHashMatch') || /[?&]moviehash=[0-9a-f]{8,}/i.test(address) ||
            /\bhash[ ._-]*match\b/i.test(words),
        official: OFFICIAL.test(words) || /^(?:retail|official)$/i.test(marks.productionType ?? ''),
        trusted: isTrue('from_trusted', 'fromTrusted', 'trusted'),
        machine: MACHINE.test(words) || isTrue('ai_translated', 'machine_translated', 'aiTranslated', 'machineTranslated', 'isAI', 'is_ai', 'ai', 'machine', 'isMachineTranslated', 'auto_translated') ||
            /^(?:machine|ai|auto)/i.test(marks.productionType ?? marks.translationType ?? ''),
        hearing: isTrue('hi', 'isHearingImpaired', 'hearing_impaired', 'hearingImpaired', 'sdh') || ((HEARING.test(words) || HEARING_SIGN.test(words)) && !NOT_HEARING.test(words)),
        forced: FORCED.test(words) || isTrue('forced', 'foreign_parts_only', 'foreignParts'),
        half: HALF.test(words),
        tool: TOOL_ID.test(id) || TOOL_WORDS.test(`${label ?? ''}\n${marks.title ?? ''}`),
        fps: readFps(marks),
        timingGroup: marks.g?.trim() || null,
    };
};

export type { ReleaseFacts, Subtitle, SubtitleFacts };
export default readSubtitle;
