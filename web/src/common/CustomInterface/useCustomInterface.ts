// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getState, subscribe } from './customInterface';

const useCustomInterface = () => useSyncExternalStore(subscribe, getState);

export default useCustomInterface;
