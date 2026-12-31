// Copyright (C) 2026 The Noir Authors

// A name keeps its own direction between words of another one.
const sayNames = (language: string, names: string[]) => new Intl.ListFormat(language, { type: 'conjunction' }).format(names.map((name) => `\u2068${name}\u2069`));

export default sayNames;
