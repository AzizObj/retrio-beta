// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';
import { DEFAULTS, LAYOUTS, OPTION_KEYS, cleanOptions, isLayout, type Layout, type Option, type Options } from './options';
import { MOVABLE_BUTTON_IDS, cleanButtonOrder, cleanButtons, moveButton, type PlayerButton } from './playerButtons';

type Saved = {
    layout: Layout,
    // Only what the person changed, kept apart for every layout.
    changes: Partial<Record<Layout, Partial<Options>>>,
    // What the person took off the player bar, in every layout.
    removedButtons: PlayerButton[],
    // The order of the buttons that can change places, the removed ones included.
    buttonOrder: PlayerButton[],
    // Whether Home suggests something new at its top.
    suggestions: boolean,
};

type State = Saved & {
    options: Options,
};

const STORAGE_KEY = 'custom-interface';

const listeners = new Set<() => void>();

const createState = (saved: Saved): State => ({
    ...saved,
    options: { ...DEFAULTS[saved.layout], ...saved.changes[saved.layout] },
});

const load = () => {
    try {
        const stored = JSON.parse(room.getItem(STORAGE_KEY) ?? '{}');
        const { layout = null, changes } = stored ?? {};
        const known = isLayout(layout);
        // The first layout takes the place of one that is not there any more, with all that the person changed in it.
        const own = known ? changes : { ...changes, [LAYOUTS[0]]: changes?.[layout ?? 'standard'] ?? changes?.[LAYOUTS[0]] };
        return createState({
            layout: known ? layout : LAYOUTS[0],
            changes: Object.fromEntries(LAYOUTS.map((key) => [key, cleanOptions(own?.[key])])),
            removedButtons: cleanButtons(stored?.removedButtons),
            buttonOrder: cleanButtonOrder(stored?.buttonOrder),
            suggestions: stored?.suggestions !== false,
        });
    } catch (error) {
        console.error('CustomInterface', error);
        return createState({ layout: LAYOUTS[0], changes: {}, removedButtons: [], buttonOrder: MOVABLE_BUTTON_IDS, suggestions: true });
    }
};

let state = load();

const apply = () => {
    const { layout, options } = state;
    const root = document.documentElement;
    root.setAttribute('data-ui-layout', layout);
    OPTION_KEYS.forEach((key) => root.setAttribute(`data-ui-${key}`, options[key]));
};

const setState = (next: State) => {
    state = next;
    apply();
    listeners.forEach((listener) => listener());
};

// Saves first, so a full storage throws and the screen never shows something that would be lost.
const store = (change: Partial<Saved>) => {
    const { layout, changes, removedButtons, buttonOrder, suggestions } = state;
    const saved = { layout, changes, removedButtons, buttonOrder, suggestions, ...change };
    room.setItem(STORAGE_KEY, JSON.stringify(saved));
    setState(createState(saved));
};

const selectLayout = (layout: Layout) => {
    if (layout !== state.layout) store({ layout });
};

const setOption = (option: Option, value: string) => {
    const { layout, changes } = state;
    store({ changes: { ...changes, [layout]: { ...changes[layout], ...cleanOptions({ [option]: value }) } } });
};

const resetOptions = () => {
    store({ changes: { ...state.changes, [state.layout]: {} } });
};

const togglePlayerButton = (button: PlayerButton) => {
    const { removedButtons } = state;
    store({
        removedButtons: removedButtons.includes(button) ?
            removedButtons.filter((id) => id !== button)
            :
            [...removedButtons, button],
    });
};

const resetPlayerButtons = () => {
    store({ removedButtons: [], buttonOrder: MOVABLE_BUTTON_IDS });
};

const movePlayerButton = (button: PlayerButton, target: PlayerButton) => {
    store({ buttonOrder: moveButton(state.buttonOrder, button, target) });
};

const showSuggestions = (suggestions: boolean) => {
    store({ suggestions });
};

window.addEventListener('storage', ({ key }) => {
    if (key === STORAGE_KEY) setState(load());
});

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const getState = () => state;

// Runs when the app starts, so the layout is there from the first paint.
apply();

export { getState, movePlayerButton, resetOptions, resetPlayerButtons, selectLayout, setOption, showSuggestions, subscribe, togglePlayerButton };
