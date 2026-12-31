// Copyright (C) 2026 The Noir Authors

import React from 'react';
import Broken from 'stremio/App/Crash/Broken';

type Props = {
    message: string,
};

// The core did not start, and nothing in the app works without it.
const Error = ({ message }: Props) => (
    <Broken error={message} parts={'\n    at the core'} isWhole={true} />
);

export default Error;
