// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { isExtraOn, subscribeToExtras, type Extra } from './extras';

const useExtra = (extra: Extra) => useSyncExternalStore(subscribeToExtras, () => isExtraOn(extra));

export default useExtra;
