// Copyright (C) 2026 The Noir Authors

const COVERS = '[role="dialog"]:not([inert]), [data-closes-first]';

// Whether something is open over the page, or over this part of what is open. Escape closes that one, and leaves the rest.
// What opens later is drawn after the others, so whatever stands before the one that this part is in lies under it.
const isPageCovered = (part: Element | null = null) => {
    const covers = Array.from(document.querySelectorAll(COVERS));
    return covers.findLastIndex((cover) => cover.contains(part)) < covers.length - 1;
};

export default isPageCovered;
