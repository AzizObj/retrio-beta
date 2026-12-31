// Copyright (C) 2026 The Noir Authors

const React = require('react');
const LibItem = require('stremio/components/LibItem');

const ContinueWatchingItem = (props) => <LibItem {...props} started={true} />;

module.exports = ContinueWatchingItem;
