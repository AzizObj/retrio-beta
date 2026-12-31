// Copyright (C) 2026 The Noir Authors

// A poster that is nearly as wide for its height as its case fills it, and loses a hair at the edges at most.
const NEARLY = 0.1;

// Whether a picture of another shape has to stand whole in its case, with some room left beside it. Both are width / height.
const isWhole = (picture: number, box: number): boolean => {
    return picture > 0 && box > 0 && Number.isFinite(picture) && Number.isFinite(box) && Math.abs(Math.log(picture / box)) > NEARLY;
};

export default isWhole;
