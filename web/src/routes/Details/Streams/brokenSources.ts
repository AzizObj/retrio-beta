// Copyright (C) 2026 The Noir Authors

import { useSyncExternalStore } from 'react';
import { getKey } from '../../Player/nextSource';

// The sources that stopped while somebody watched, so the play button does not start one of them again. A link can hold
// a key of the person, so they stay in the memory and never reach the disk.
type Broken = { key: string | null, label: string | null, since: number };

// Many a source is only gone for a while.
const MEMORY = 60 * 60 * 1000;

let broken: Broken[] = [];
const listeners = new Set<() => void>();

const change = (next: Broken[]) => {
    broken = next;
    listeners.forEach((listener) => listener());
};

// The same file from the same add-on, also when it has a new link by now.
const getLabel = ({ name, behaviorHints }: Stream): string | null => {
    return name && behaviorHints?.filename ? `${name}\n${behaviorHints.filename}` : null;
};

const isSame = (stream: Stream) => {
    const key = getKey(stream);
    const label = getLabel(stream);
    return (other: Broken) => (key !== null && other.key === key) || (label !== null && other.label === label);
};

const forgetBroken = (stream: Stream) => {
    const same = isSame(stream);
    if (broken.some(same)) change(broken.filter((other) => !same(other)));
};

const markBroken = (stream: Stream) => {
    const same = isSame(stream);
    change([...broken.filter((other) => !same(other)), { key: getKey(stream), label: getLabel(stream), since: Date.now() }]);
};

const isBroken = (stream: Stream): boolean => {
    const same = isSame(stream);
    return broken.some((other) => Date.now() - other.since < MEMORY && same(other));
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// The title page stays open under the player, so it hears what happened there.
const useBrokenSources = () => useSyncExternalStore(subscribe, () => broken);

export { forgetBroken, isBroken, markBroken, useBrokenSources };
