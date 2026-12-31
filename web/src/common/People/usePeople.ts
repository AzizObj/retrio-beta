// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getPeople, subscribeToPeople } from './people';

const usePeople = () => useSyncExternalStore(subscribeToPeople, getPeople);

export default usePeople;
