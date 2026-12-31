// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const { default: readDescription } = loadSource('src/routes/Details/Sources/readDescription.ts');
const { getSources } = loadSource('src/routes/Details/Sources/getSources.ts');
const { getQualities, getQuality } = loadSource('src/routes/Details/Streams/quality.ts');

describe('the words of a source', () => {
    it('take one line and the size next to it', () => {
        expect(readDescription('📺 SS01 · EE05\nBluRay REMUX · AVC\n────────────\n7.81 GB · 39m')).toEqual({
            detail: 'BluRay REMUX · AVC', side: '7.81 GB · 39m',
        });
        expect(readDescription('📺 SE05 · EE05\n· HEVC\n────────────\n2.66 GB · 22m')).toEqual({
            detail: 'HEVC', side: '2.66 GB · 22m',
        });
    });

    it('keep a long line whole', () => {
        expect(readDescription('Show.S01E05.1080p.BluRay.x265\n👤 89 💾 8.42 GB ⚙️ ThePirateBay')).toEqual({
            detail: 'Show.S01E05.1080p.BluRay.x265 · 👤 89 💾 8.42 GB ⚙️ ThePirateBay', side: null,
        });
    });

    it('only lose the number of the episode when there is nothing else in the line', () => {
        expect(readDescription('S01E05').detail).toBe('');
        expect(readDescription('📺 ꜱ01 · ᴇ05').detail).toBe('');
        expect(readDescription('S01E05 مترجم').detail).toBe('S01E05 مترجم');
        expect(readDescription('S01E05 HDR').detail).toBe('S01E05 HDR');
    });

    it('may be missing', () => {
        expect(readDescription(undefined)).toEqual({ detail: '', side: null });
        expect(readDescription('\n\n')).toEqual({ detail: '', side: null });
    });
});

describe('the list of sources', () => {
    const [first, second, third] = [{ name: '4K' }, { name: 'FHD' }, { name: 'FHD' }];
    const groups = [
        { addon: { transportUrl: 'one' }, name: 'One', streams: [first, second] },
        { addon: { transportUrl: 'two' }, name: 'Two', streams: [third] },
    ];
    const getIds = (playing) => getSources(groups, playing).map(({ id }) => id);

    it('follows the addons', () => {
        expect(getIds(null)).toEqual(['one 0', 'one 1', 'two 0']);
        expect(getSources(groups, null)[2]).toEqual({ id: 'two 0', stream: third, addonUrl: 'two', addonName: 'Two' });
        expect(getSources([], null)).toEqual([]);
    });

    it('begins with the one behind the main button', () => {
        expect(getIds(third)).toEqual(['two 0', 'one 0', 'one 1']);
        expect(getIds(first)).toEqual(['one 0', 'one 1', 'two 0']);
    });

    it('ends with the links to other apps', () => {
        const link = { name: 'Shop', externalUrl: 'https://shop.test' };
        const withLink = [{ addon: { transportUrl: 'shop' }, name: 'Shop', streams: [link] }, ...groups];
        const getNames = (playing) => getSources(withLink, playing).map(({ addonName }) => addonName);
        expect(getNames(null)).toEqual(['One', 'One', 'Two', 'Shop']);
        // Somebody may have played it the last time.
        expect(getNames(link)).toEqual(['Shop', 'One', 'One', 'Two']);
    });
});

describe('the quality', () => {
    it('is read from decorated letters too', () => {
        expect(getQuality({ name: '𝟰𝗞 ᴡᴇʙ-ᴅʟ' })).toBe('4K');
        expect(getQuality({ name: 'Addon', description: '1080p' })).toBe('1080p');
        expect(getQuality({ name: 'Addon' })).toBe(null);
        expect(getQualities([{ name: '720p' }, { name: 'ꜰʜᴅ' }, { name: '4K' }])).toEqual(['4K', '1080p', '720p']);
    });
});
