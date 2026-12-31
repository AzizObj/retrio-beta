// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';
import { identity, places, type Look, type Theme } from './builtInThemes';
import { createVariables } from './palette';

type State = {
    theme: Theme,
    // True black under the theme of the identity. The other themes are their colors, and black would take those away.
    oled: boolean,
};

const STORAGE_KEY = 'custom-themes';
const STYLESHEET_ID = 'custom-theme';

const listeners = new Set<() => void>();

const read = () => {
    try {
        return JSON.parse(room.getItem(STORAGE_KEY) ?? '{}') ?? {};
    } catch (error) {
        console.error('CustomThemes', error);
        return {};
    }
};

// A theme that is not there any more gives its place to the one of the identity.
const load = (): State => {
    const { selected, oled } = read();
    return { theme: places.find(({ id }) => id === selected) ?? identity, oled: oled !== false };
};

let state = load();

// For screens that turn a black pixel off. What is left of the theme is the light on it.
const oledIdentity: Theme = { ...identity, palette: { ...identity.palette, background: '#000000', glow: '#000000' } };

const getLook = (theme: Theme, oled: boolean): Look => oled && theme === identity ? oledIdentity : theme;

const apply = () => {
    let style = document.getElementById(STYLESHEET_ID);
    if (style === null) {
        style = document.createElement('style');
        style.id = STYLESHEET_ID;
        document.head.appendChild(style);
    }
    const variables = createVariables(getLook(state.theme, state.oled).palette);
    const declarations = Object.entries(variables).map(([name, value]) => `--${name}: ${value};`);
    style.textContent = `:root:root { ${declarations.join(' ')} }`;
    // A theme may have a few colors of its own in the style of the app, which the five colors of a palette cannot say.
    document.documentElement.setAttribute('data-theme', state.theme.id);
};

const setState = (next: State) => {
    state = next;
    apply();
    listeners.forEach((listener) => listener());
};

// Saves first, so a full storage throws and the screen never shows something that would be lost.
// What an earlier version kept beside these two stays, so going back to it loses nothing.
const store = (theme: Theme, oled: boolean) => {
    room.setItem(STORAGE_KEY, JSON.stringify({ ...read(), selected: theme.id, oled }));
    setState({ theme, oled });
};

const selectTheme = (theme: Theme) => {
    if (theme !== state.theme) store(theme, state.oled);
};

const setOled = (oled: boolean) => {
    if (oled !== state.oled) store(state.theme, oled);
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

// Runs when the app starts, so the chosen colors are there from the first paint.
apply();

export { getLook, getState, selectTheme, setOled, subscribe };
