// Copyright (C) 2026 The Noir Authors

// The library that draws styled subtitles brings a second copy of itself, for browsers without WebAssembly. The app
// always has WebAssembly, so that copy (4.8 MB) stays out of the build.
module.exports = function() {
    const assets = require(this.resourcePath);
    return `module.exports = ${JSON.stringify({ ...assets, legacyWorkerSource: undefined })};`;
};
