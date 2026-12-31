// Copyright (C) 2026 The Noir Authors

// The word of the core for an add-on that did answer, and has nothing. Some of its models give the word alone, and some
// give it as the type of the error.
const EMPTY = 'EmptyContent';

const isEmptyAnswer = (error: unknown): boolean =>
    (typeof error === 'object' && error !== null ? (error as { type?: unknown }).type : error) === EMPTY;

export default isEmptyAnswer;
