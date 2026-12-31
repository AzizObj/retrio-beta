// Copyright (C) 2026 The Noir Authors

// The text weight option (Regular, Bold) raises every weight in the app by the same step, so a label of 500 and a title
// of 700 both get heavier, not only the text that has no weight of its own.
// It turns `font-weight: 600` into `calc(600 + var(--text-weight-shift, 0))`, and the weight in a `font` of its own the
// same way. The option sets the shift.
// Font faces are left as they are: there the weight says which weights a font file has.

const NAMED = { normal: 400, bold: 700 };

const shift = (weight) => `calc(${weight} + var(--text-weight-shift, 0))`;

const textWeight = () => ({
    postcssPlugin: 'text-weight',
    Declaration: {
        'font-weight': (declaration) => {
            const parent = declaration.parent;
            if (parent && parent.type === 'atrule' && parent.name === 'font-face') return;
            const value = declaration.value.trim();
            const weight = /^\d+$/.test(value) ? Number(value) : NAMED[value];
            if (weight === undefined) return;
            declaration.value = shift(weight);
        },
        // A size always has a unit, so three digits alone are the weight. Without one it is that of plain text.
        'font': (declaration) => {
            const value = declaration.value.trim();
            if (value.includes('--text-weight-shift') || /^(inherit|initial|unset|revert)/.test(value)) return;
            const [, style = '', weight, rest] = /^(italic\s+|normal\s+)?(\d{3}\s+|bold\s+)?(.*)$/s.exec(value);
            const known = weight ? NAMED[weight.trim()] ?? Number(weight) : NAMED.normal;
            declaration.value = `${style}${shift(known)} ${rest}`;
        },
    },
});

textWeight.postcss = true;

module.exports = textWeight;
