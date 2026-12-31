// Copyright (C) 2026 The Noir Authors

const MAX_FONT_SIZE = 50 * 1024 * 1024;
const TRUETYPE = 0x00010000;
const TRUETYPE_APPLE = 0x74727565; // 'true'
const OPENTYPE = 0x4F54544F; // 'OTTO'
const NAME_TABLE = 0x6E616D65; // 'name'
const FAMILY_NAME_ID = 1;
const FULL_NAME_ID = 4;
const POSTSCRIPT_NAME_ID = 6;
const ENGLISH_US = 0x0409;

type FontNames = {
    family: string,
    fullName: string,
    postscriptName: string,
};

type FontErrorCode = 'unsupported' | 'tooLarge' | 'invalid' | 'storage';

type FontError = Error & { code: FontErrorCode };

// Not a class: TypeScript compiles to ES5 here, where `instanceof` does not work for subclasses of Error.
const createFontError = (code: FontErrorCode): FontError => Object.assign(new Error(code), { code });

const readNameTable = (view: DataView, tableOffset: number) => {
    const count = view.getUint16(tableOffset + 2);
    const stringsOffset = tableOffset + view.getUint16(tableOffset + 4);
    const names = new Map<number, { value: string, score: number }>();

    for (let i = 0; i < count; i++) {
        const record = tableOffset + 6 + i * 12;
        const platform = view.getUint16(record);
        const language = view.getUint16(record + 4);
        const nameId = view.getUint16(record + 6);
        if (![FAMILY_NAME_ID, FULL_NAME_ID, POSTSCRIPT_NAME_ID].includes(nameId)) continue;

        const length = view.getUint16(record + 8);
        const bytes = new Uint8Array(view.buffer, stringsOffset + view.getUint16(record + 10), length);
        // Platform 1 (Macintosh) stores single byte names, the others store UTF-16.
        const value = new TextDecoder(platform === 1 ? 'macintosh' : 'utf-16be').decode(bytes).replace(/\0/g, '').trim();
        const score = platform === 3 ? (language === ENGLISH_US ? 3 : 2) : 1;
        if (value.length > 0 && score > (names.get(nameId)?.score ?? 0)) {
            names.set(nameId, { value, score });
        }
    }

    return names;
};

// Only TTF and OTF are accepted: they are the formats that work in both the browser and mpv.
const parseFont = (buffer: ArrayBuffer, filename: string): FontNames => {
    if (buffer.byteLength > MAX_FONT_SIZE) throw createFontError('tooLarge');
    if (buffer.byteLength < 12) throw createFontError('invalid');

    const view = new DataView(buffer);
    if (![TRUETYPE, TRUETYPE_APPLE, OPENTYPE].includes(view.getUint32(0))) throw createFontError('unsupported');

    const fallback = filename.replace(/\.[^.]+$/, '');
    try {
        const tables = view.getUint16(4);
        for (let i = 0; i < tables; i++) {
            const record = 12 + i * 16;
            if (view.getUint32(record) !== NAME_TABLE) continue;
            const names = readNameTable(view, view.getUint32(record + 8));
            const family = names.get(FAMILY_NAME_ID)?.value ?? fallback;
            const fullName = names.get(FULL_NAME_ID)?.value ?? family;
            return { family, fullName, postscriptName: names.get(POSTSCRIPT_NAME_ID)?.value ?? fullName };
        }
    } catch {
        throw createFontError('invalid');
    }

    return { family: fallback, fullName: fallback, postscriptName: fallback };
};

// mpv finds OpenType (CFF) fonts by their PostScript name, and TrueType fonts by their full name.
const getMpvFontName = (data: ArrayBuffer, fullName: string) => {
    return new DataView(data).getUint32(0) === OPENTYPE ? parseFont(data, fullName).postscriptName : fullName;
};

export { parseFont, createFontError, getMpvFontName };
export type { FontError };
