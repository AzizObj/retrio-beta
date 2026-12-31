// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getSourceChoice, subscribeToSourceChoice } from './choice';

const useSourceChoice = () => useSyncExternalStore(subscribeToSourceChoice, getSourceChoice);

export default useSourceChoice;
