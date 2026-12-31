// Copyright (C) 2026 The Noir Authors

const ELLIPSIS = '…';

// The longest start of a text that fits, cut after a whole word when it has more than one.
const cutText = (text: string, fits: (text: string) => boolean): string => {
    if (fits(text)) return text;

    let short = 0;
    let long = text.length;
    while (long - short > 1) {
        const middle = Math.floor((short + long) / 2);
        if (fits(text.slice(0, middle).trimEnd() + ELLIPSIS)) short = middle;
        else long = middle;
    }

    const start = text.slice(0, short);
    const words = /\s/.test(text.charAt(short)) ? start : start.replace(/\s+\S*$/, '');
    return words.replace(/[\s:,.،؛\-–—]+$/, '') + ELLIPSIS;
};

export default cutText;
