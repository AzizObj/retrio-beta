// Copyright (C) 2026 The Noir Authors

// As many as "--tint-1" and on in App/styles.less.
const TINTS = 8;

// The quiet color of something without a picture of its own: always the same one for the same id.
const getTint = (id: string): string => {
    let sum = 0;
    for (const letter of id) sum = (sum * 31 + (letter.codePointAt(0) as number)) % 65521;
    return `var(--tint-${sum % TINTS + 1})`;
};

export default getTint;
