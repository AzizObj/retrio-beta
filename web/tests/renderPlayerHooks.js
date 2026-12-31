// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

// Give the hooks a new render when the test asks, and keep their state and effect cleanups between renders.
const renderHooks = (makeHooks, mocks = {}) => {
    const slots = [];
    const effects = [];
    let next = 0;
    const remember = (value, deps) => {
        const index = next++;
        const previous = slots[index];
        if (previous && deps.every((dep, i) => Object.is(dep, previous.deps[i]))) return previous;
        return slots[index] = { value, deps };
    };
    const react = {
        useRef: (current) => (slots[next++] ??= { current }),
        useState: (first) => {
            const index = next++;
            const slot = slots[index] ??= { value: typeof first === 'function' ? first() : first };
            return [slot.value, (next) => { slot.value = typeof next === 'function' ? next(slot.value) : next; }];
        },
        useReducer: (reduce, first) => {
            const index = next++;
            const slot = slots[index] ??= { value: first };
            return [slot.value, (action) => { slot.value = reduce(slot.value, action); }];
        },
        useSyncExternalStore: (_subscribe, read) => read(),
        useCallback: (callback, deps) => remember(callback, deps).value,
        useEffect: (effect, deps) => {
            const cleanup = slots[next]?.cleanup;
            const slot = remember(effect, deps);
            if (slot.value === effect) effects.push({ cleanup, start: () => { slot.cleanup = effect(); } });
        },
    };
    react.useMemo = (make, deps) => {
        const slot = remember(make, deps);
        if (!Object.hasOwn(slot, 'result')) slot.result = make();
        return slot.result;
    };
    const run = makeHooks((name) => loadSource(`src/routes/Player/${name}.ts`, { react, ...mocks }).default);
    return {
        render: (props) => {
            next = 0;
            const result = run(props);
            // Like React: everything old is over before anything new starts.
            const changed = effects.splice(0);
            changed.forEach(({ cleanup }) => cleanup?.());
            changed.forEach(({ start }) => start());
            return result;
        },
        close: () => slots.forEach((slot) => slot.cleanup?.()),
    };
};

module.exports = renderHooks;
