// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';

let host: HTMLElement | null = null;
const listeners = new Set<() => void>();

export const setHost = (element: HTMLElement | null) => {
    host = element;
    listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const getHost = () => host;

export const useHost = () => useSyncExternalStore(subscribe, getHost);
