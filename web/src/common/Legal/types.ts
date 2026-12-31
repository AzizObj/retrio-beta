// Copyright (C) 2026 The Noir Authors

export type Part = {
    title: string,
    text: string[],
};

export type Words = {
    title: string,
    // What somebody has to know who reads nothing else.
    short: string,
    parts: Part[],
};

// The languages without a text of their own show the English one.
export type LegalText = Record<'en-US' | 'ar-AR', Words>;
