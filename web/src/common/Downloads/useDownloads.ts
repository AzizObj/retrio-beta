// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getDownloads, subscribeToDownloads } from './engine';

// The films of this computer. Null when there is no engine that keeps them.
const useDownloads = () => useSyncExternalStore(subscribeToDownloads, getDownloads);

export default useDownloads;
