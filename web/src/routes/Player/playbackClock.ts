// Copyright (C) 2026 The Noir Authors

type Position = { time: number | null, buffered: number | null };

// Keep the original media events, including seeks and null on unload. Consumers can
// subscribe to just the value they display, or read the current time when pressed.
export const createPlaybackClock = () => {
    let position: Position = { time: null, buffered: null };
    const listeners = new Set<() => void>();
    const timeListeners = new Set<() => void>();
    const subscribe = (group: Set<() => void>) => (listener: () => void) => {
        group.add(listener);
        return () => { group.delete(listener); };
    };
    return {
        subscribe: subscribe(listeners),
        subscribeTime: subscribe(timeListeners),
        read: () => position,
        time: () => position.time,
        update: (name: keyof Position, value: number | null) => {
            if (Object.is(value, position[name])) return;
            position = { ...position, [name]: value };
            if (name === 'time') timeListeners.forEach((listener) => listener());
            listeners.forEach((listener) => listener());
        },
    };
};

export type PlaybackClock = ReturnType<typeof createPlaybackClock>;
