// Copyright (C) 2017-2026 Smart code 203358507

import { INTERFACE_SCALES } from './CONSTANTS';

const mediaQueries = new Map<CSSMediaRule, string>();
let cssScale = 1;

// With the sizes that are not offered any more, the letters grew by only two thirds of the number. Whoever chose one of
// them keeps what was on the screen: 120 looked like 113, so it becomes 110.
const asItLooked = (value: number) => INTERFACE_SCALES.includes(value) ? value : 100 + (value - 100) * 2 / 3;

const normalizeInterfaceScale = (value: number): number => {
    if (!Number.isFinite(value)) return 100;
    const looked = asItLooked(value);
    return INTERFACE_SCALES.reduce((nearest: number, scale: number) => Math.abs(scale - looked) < Math.abs(nearest - looked) ? scale : nearest);
};

// The letters of a page, in pixels, as App/styles.less draws them: this much, and a share of the width.
const LETTERS = 10.67;
const LETTERS_OF_WIDTH = 0.002083;
const limitLetters = (size: number) => Math.min(Math.max(size, 14), 18);

/**
 * How far the page is zoomed in, in percent, so what is on the screen is as much larger as the size says. A page that is
 * zoomed in is narrower and has smaller letters, so the zoom goes a little further than the size: with the plain
 * number, 125% made the letters larger by only a sixth.
 */
const getZoom = (scale: number, screenWidth: number): number => {
    const ofWidth = screenWidth * LETTERS_OF_WIDTH;
    const onScreen = limitLetters(LETTERS + ofWidth) * scale / 100;
    // On a very wide screen the share of the width alone is enough, and the letters of the page are the largest ones.
    const onPage = onScreen > ofWidth ? limitLetters(onScreen * LETTERS / (onScreen - ofWidth)) : 18;
    return Math.round(onScreen / onPage * 100);
};

// The pages are drawn for a window of at least this size, so in a smaller one the interface grows only as far as it fits.
const MIN_WIDTH = 1000;
const MIN_HEIGHT = 600;

const getLargestScale = (width: number, height: number, screenWidth: number): number => (
    INTERFACE_SCALES.filter((scale: number) => {
        const zoom = getZoom(scale, screenWidth);
        return scale <= 100 || width * 100 >= MIN_WIDTH * zoom && height * 100 >= MIN_HEIGHT * zoom;
    }).pop() ?? 100
);

const getInterfaceScale = () => cssScale;

// Pointer coordinates include CSS zoom; positioned UI uses unzoomed CSS pixels.
const getInterfaceRect = (element: Element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return new DOMRect(x / cssScale, y / cssScale, width / cssScale, height / cssScale);
};

const scaleMediaQuery = (query: string, scale = cssScale) => query.replace(
    /((?:min|max)-(?:width|height):\s*)([\d.]+)px/g,
    (_, feature, value) => `${feature}${Number(value) * scale}px`
);

const setInterfaceScale = (scale: number) => {
    if (scale === cssScale) return;

    const collectMediaQueries = (rules: CSSRuleList) => {
        Array.from(rules).forEach((rule) => {
            if (rule instanceof CSSMediaRule && !mediaQueries.has(rule)) {
                mediaQueries.set(rule, rule.media.mediaText);
            }
            if ('cssRules' in rule) collectMediaQueries((rule as CSSGroupingRule).cssRules);
        });
    };

    // The app's extracted styles are same-origin and loaded before React mounts.
    Array.from(document.styleSheets).forEach((sheet) => {
        if (sheet.href && new URL(sheet.href).origin === location.origin) {
            collectMediaQueries(sheet.cssRules);
        }
    });

    // CSS zoom does not change viewport media queries like native page zoom does.
    mediaQueries.forEach((query, rule) => {
        rule.media.mediaText = scaleMediaQuery(query, scale);
    });

    cssScale = scale;
    document.documentElement.style.setProperty('--interface-scale', String(scale));
    window.dispatchEvent(new Event('resize'));
};

export { getZoom, normalizeInterfaceScale, getLargestScale, getInterfaceScale, getInterfaceRect, scaleMediaQuery, setInterfaceScale };
