// Copyright (C) 2026 The Noir Authors

import type { MutableRefObject } from 'react';

declare const useLiveRef: <T>(value: T) => MutableRefObject<T>;

export = useLiveRef;
