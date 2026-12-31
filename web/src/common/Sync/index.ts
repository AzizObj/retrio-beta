// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { showCode } from './code';
import { chooseFolder, getCode, getState, joinServer, joinSync, prepareSync, startSync, stopSync, subscribe } from './sync';
import translations from './translations';

const useSync = () => useSyncExternalStore(subscribe, getState);

export { chooseFolder, getCode, joinServer, joinSync, prepareSync, showCode, startSync, stopSync, translations, useSync };
export type { Files } from './sync';
