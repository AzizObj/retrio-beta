// Copyright (C) 2026 The Noir Authors

import { useLayoutEffect, useRef } from 'react';
import cutText from './cutText';

const FIT_STEP = 0.1;

// The biggest letters that hold the whole text without breaking a word. When none do, the text is cut anyway, so then
// the letters are only as small as its longest word needs. Says whether the whole text is there.
const shrink = (element: HTMLElement, smallest: number, fits: () => boolean): boolean => {
    const { style } = element;
    const setFit = (fit: number) => style.setProperty('--fit', fit.toFixed(2));
    style.overflowWrap = 'normal';
    style.wordBreak = 'normal';

    let whole: number | null = null;
    for (let fit = 1; fit >= smallest - 0.001; fit -= FIT_STEP) {
        setFit(fit);
        // A word that is wider than the line sticks out of it as long as it may not be broken.
        const isBroken = element.scrollWidth > element.clientWidth;
        if (!isBroken && fits()) return true;
        if (!isBroken) whole ??= fit;
    }

    setFit(whole ?? smallest);
    if (whole === null) {
        style.overflowWrap = '';
        style.wordBreak = '';
    }
    return false;
};

// Big letters stand in lines as high as they are, so the first line that "line-clamp" hides shows its tops under the last one.
// This leaves that line out of the text. The element says how many it has room for: "--lines" in its styles.
// With "--smallest-fit" the letters get smaller first, down to that part of their size: the font size is multiplied by "--fit".
// With "--lines-of-small" a text that is still too long gets that many lines before anything of it is left out.
const useCutText = <T extends HTMLElement>(text: string | null | undefined) => {
    const ref = useRef<T>(null);

    useLayoutEffect(() => {
        const element = ref.current;
        const node = element?.firstChild;
        if (!text) element?.style.removeProperty('--fit');
        if (!element || !text || !(node instanceof Text)) return;

        const fit = () => {
            const style = getComputedStyle(element);
            let lines = parseInt(style.getPropertyValue('--lines'));
            const linesOfSmall = parseInt(style.getPropertyValue('--lines-of-small'));
            const smallest = parseFloat(style.getPropertyValue('--smallest-fit')) || 1;
            if (!(lines > 0) || !(parseFloat(style.lineHeight) > 0)) return;

            const fits = (value: string) => {
                node.data = value;
                return element.clientHeight <= lines * parseFloat(style.lineHeight) + parseFloat(style.paddingBlockStart) + parseFloat(style.paddingBlockEnd) + 1;
            };
            node.data = text;
            if (smallest < 1 && !shrink(element, smallest, () => fits(text)) && linesOfSmall > lines) {
                lines = linesOfSmall;
                shrink(element, smallest, () => fits(text));
            }
            node.data = cutText(text, fits);
        };

        let width = 0;
        const observer = new ResizeObserver(() => {
            if (element.clientWidth !== width) {
                width = element.clientWidth;
                fit();
            }
        });
        fit();
        width = element.clientWidth;
        observer.observe(element);
        document.fonts.addEventListener('loadingdone', fit);
        return () => {
            observer.disconnect();
            document.fonts.removeEventListener('loadingdone', fit);
        };
    }, [text]);

    return ref;
};

export default useCutText;
