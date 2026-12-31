// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getEngine, subscribeToEngine } from './engine';

const useEngine = () => useSyncExternalStore(subscribeToEngine, getEngine);

export default useEngine;
