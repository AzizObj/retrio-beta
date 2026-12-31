// Copyright (C) 2026 The Noir Authors

// What the search field plays. Nobody looks for a film by the address of a video.
const isLink = (text: string) => /^(https?:\/\/|magnet:)./i.test(text.trim());

export default isLink;
