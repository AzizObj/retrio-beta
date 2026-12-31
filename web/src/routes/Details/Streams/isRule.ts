// Copyright (C) 2026 The Noir Authors

// Some addons draw a line with characters.
const RULE = /^[\s\u2500-\u257f\u2010-\u2015_=~-]{4,}$/;

const isRule = (line: string) => RULE.test(line);

export default isRule;
