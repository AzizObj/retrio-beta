// Copyright (C) 2026 The Noir Authors

const { createSmoothText, getDirection, getSurroundings, parseColor, parseShadows, withNeighbours } = require('@stremio/stremio-video/src/withHTMLSubtitles/smoothText');

const ARABIC = '\u061C';
const HEBREW = '\u200F';
const LATIN = '\u200E';
const JOINER = '\u200D';

// A page where the letters have these pixels, and that counts what is made in it.
const createPage = (alphas) => {
    const observed = [];
    class Observer {
        observe(element) { observed.push(element); }
        disconnect() { observed.length = 0; }
    }
    const context = { fillText: () => {}, getImageData: () => ({ data: alphas.flatMap((alpha) => [0, 0, 0, alpha]) }) };
    const view = { ResizeObserver: Observer, MutationObserver: Observer, addEventListener: () => {}, removeEventListener: () => {} };
    const layer = { ownerDocument: { defaultView: view, createElement: () => ({ getContext: () => context }) }, parentElement: {} };
    layer.ownerDocument.fonts = { addEventListener: () => {}, removeEventListener: () => {} };
    return { layer, observed };
};
const createLoader = () => {
    let load;
    jest.isolateModules(() => {
        load = require('@stremio/stremio-video/src/withHTMLSubtitles/smoothText').createSmoothText;
    });
    return load;
};

describe('the direction of a line on the canvas', () => {
    it('is the one of its first letter, whatever stands before it', () => {
        expect(getDirection('- 25% قال The Office')).toBe('rtl');
        expect(getDirection('"The Office" قال')).toBe('ltr');
        expect(getDirection('מה שלומך?')).toBe('rtl');
        expect(getDirection('你好')).toBe('ltr');
        expect(getDirection('🎵 مرحبا everybody!')).toBe('rtl');
    });

    it('follows the sign that the subtitle was given', () => {
        expect(getDirection(`${HEBREW}FBI في الطريق.`)).toBe('rtl');
        expect(getDirection(`${LATIN}.في الطريق`)).toBe('ltr');
    });

    it('is from the left when there is no letter', () => {
        expect(getDirection('... 1984')).toBe('ltr');
        expect(getDirection('')).toBe('ltr');
    });
});

describe('a piece of a line that is drawn alone', () => {
    it('keeps what stood around it, so its numbers and marks stay in their place', () => {
        expect(withNeighbours('25%', 'خصم ', '')).toBe(`${ARABIC}25%`);
        expect(withNeighbours('25%', 'שלום ', ' off')).toBe(`${HEBREW}25%${LATIN}`);
        expect(withNeighbours('day', 'a ', '!')).toBe(`${LATIN}day`);
    });

    it('is left as it is when it is the whole line', () => {
        expect(withNeighbours('كيف حالك؟', '', '')).toBe('كيف حالك؟');
    });

    it('keeps the hands of Arabic letters together', () => {
        expect(withNeighbours('اب', 'كت', ' هنا')).toBe(`${ARABIC}${JOINER}اب${ARABIC}`);
        expect(withNeighbours('كت', '', 'اب')).toBe(`كت${JOINER}${ARABIC}`);
        expect(withNeighbours('بيت', 'كِتَ', '')).toBe(`${ARABIC}${JOINER}بيت`);
        expect(withNeighbours('\u0650تاب', 'ك', '')).toBe(`${ARABIC}${JOINER}\u0650تاب`);
    });

    it('does not join a letter that never holds the next one, or another word', () => {
        expect(withNeighbours('ب', 'با', '')).toBe(`${ARABIC}ب`);
        expect(withNeighbours('هنا', 'كتب ', '')).toBe(`${ARABIC}هنا`);
        expect(withNeighbours('هنا', 'day', '')).toBe(`${LATIN}هنا`);
    });
});

describe('what stands around a place of the text', () => {
    it('is what the line of that place has, and nothing of the lines around it', () => {
        const text = 'one\n12 كتاب day\n!';
        const { starts, before, after } = getSurroundings(text);
        const line = text.indexOf('12');
        expect([starts[line], before[line], after[line]]).toEqual([line, '', ARABIC]);
        const space = text.indexOf(' day');
        expect([starts[space], before[space], after[space]]).toEqual([line, ARABIC, LATIN]);
        expect([before[text.length], after[text.length - 1], after[text.length]]).toEqual(['', '', '']);
        expect(after[3]).toBe('');
    });

    it('is there for an empty text too', () => {
        expect(getSurroundings('')).toEqual({ starts: [0], before: [''], after: [''] });
    });
});

describe('the look that the page gives a subtitle', () => {
    it('reads every shadow with its colour', () => {
        expect(parseShadows('rgb(0, 0, 0) -2.4px 0px 2.4px, rgba(10, 20, 30, 0.5) 1px 2px 0px')).toEqual([
            { color: 'rgb(0, 0, 0)', x: -2.4, y: 0, blur: 2.4 },
            { color: 'rgba(10, 20, 30, 0.5)', x: 1, y: 2, blur: 0 },
        ]);
        expect(parseShadows('none')).toEqual([]);
    });

    it('reads a colour that is half seen', () => {
        expect(parseColor('rgb(255, 255, 255)')).toMatchObject({ solid: 'rgb(255, 255, 255)', alpha: 1 });
        expect(parseColor('rgba(255, 200, 0, 0.4)')).toMatchObject({ solid: 'rgb(255, 200, 0)', alpha: 0.4 });
        expect(parseColor('rgb(255, 255, 0)').light).toBeGreaterThan(parseColor('rgb(0, 0, 255)').light);
    });
});

describe('where the letters are drawn', () => {
    it('leaves them to the page where Windows smooths them', () => {
        const { layer, observed } = createPage([0, 90, 255, 180]);
        createLoader()(layer).watch([{ style: { textShadow: '' } }]);
        expect(observed).toEqual([]);
    });

    it('watches every line where Windows does not', () => {
        const { layer, observed } = createPage([0, 255, 255, 0]);
        const lines = [{ style: { textShadow: '' } }, { style: { textShadow: '' } }];
        const smoothText = createLoader()(layer);
        smoothText.watch(lines);
        expect(observed).toEqual([layer, ...lines, layer.parentElement]);
        smoothText.watch([]);
        expect(observed).toEqual([]);
    });

    it('leaves them to the page when nothing could be drawn to look at', () => {
        const { layer, observed } = createPage([0, 0, 0]);
        createLoader()(layer).watch([{ style: { textShadow: '' } }]);
        expect(observed).toEqual([]);
        expect(() => createSmoothText(layer).clear()).not.toThrow();
    });
});
