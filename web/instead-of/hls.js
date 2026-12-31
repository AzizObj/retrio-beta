// Copyright (C) 2026 The Noir Authors

// Stands where the player of a page asks for "hls.js", whose licence does not go together with the one of the app. In the app
// mpv plays everything. In a browser, the browser itself plays such a stream when it can.
module.exports = { isSupported: () => false };
