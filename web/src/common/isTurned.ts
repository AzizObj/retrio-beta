// Copyright (C) 2026 The Noir Authors

// The page starts at the right. A part that never turns, like the tape of the film, says so in its own styles.
const isTurned = (element: Element = document.documentElement) => getComputedStyle(element).direction === 'rtl';

export default isTurned;
