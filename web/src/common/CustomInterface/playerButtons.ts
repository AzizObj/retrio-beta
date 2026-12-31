// Copyright (C) 2026 The Noir Authors

import { room } from '../People/room';

// The buttons of the player bar that a person can take away, in the order of the bar.
const PLAYER_BUTTONS = {
    volume: { icon: 'volume-high', name: 'UI_PLAYER_VOLUME' },
    seek: { icon: 'seek-back', name: 'UI_PLAYER_SEEK' },
    next: { icon: 'next', name: 'UI_PLAYER_NEIGHBOURS' },
    subtitles: { icon: 'subtitles', name: 'SUBTITLES' },
    audio: { icon: 'audio-tracks', name: 'AUDIO_TRACKS' },
    speed: { icon: 'speed', name: 'PLAYBACK_SPEED' },
    upscaler: { icon: 'upscale', name: 'UPSCALER' },
    scale: { icon: 'video-scale-fit', name: 'UI_PLAYER_SCALE' },
    pip: { icon: 'pip-enter', name: 'PLAYER_PICTURE_IN_PICTURE' },
    cast: { icon: 'cast', name: 'UI_PLAYER_CAST' },
    statistics: { icon: 'network', name: 'PLAYER_STATISTICS' },
} as const;

type PlayerButton = keyof typeof PLAYER_BUTTONS;

const PLAYER_BUTTON_IDS = Object.keys(PLAYER_BUTTONS) as PlayerButton[];

// These stand around the play button, so only the other ones can change places.
const FIXED_BUTTONS: PlayerButton[] = ['volume', 'seek', 'next'];
const MOVABLE_BUTTON_IDS = PLAYER_BUTTON_IDS.filter((id) => !FIXED_BUTTONS.includes(id));

// Keeps the saved order, and puts the buttons that it does not know yet at the end.
const cleanButtonOrder = (value: unknown): PlayerButton[] => {
    const saved = Array.isArray(value) ? value.filter((id, index) => MOVABLE_BUTTON_IDS.includes(id) && value.indexOf(id) === index) : [];
    return [...saved, ...MOVABLE_BUTTON_IDS.filter((id) => !saved.includes(id))];
};

// Puts the button in the place of another one, and the buttons between them make room.
const moveButton = (order: PlayerButton[], button: PlayerButton, target: PlayerButton): PlayerButton[] => {
    const place = order.indexOf(target);
    if (place === -1 || !order.includes(button)) return order;
    const others = order.filter((id) => id !== button);
    return [...others.slice(0, place), button, ...others.slice(place)];
};

// Drops whatever this version does not know.
const cleanButtons = (value: unknown): PlayerButton[] => {
    return Array.isArray(value) ? PLAYER_BUTTON_IDS.filter((id) => value.includes(id)) : [];
};

// The bar of a narrower window has room for the main buttons alone.
const NARROW_BAR = '(max-width: 1100px)';

export { MOVABLE_BUTTON_IDS, NARROW_BAR, PLAYER_BUTTONS, PLAYER_BUTTON_IDS, cleanButtonOrder, cleanButtons, moveButton };
export type { PlayerButton };

const oldOrder = ['pip', 'cast', 'statistics', 'speed', 'upscaler', 'scale', 'subtitles', 'audio'];
const defaultRemoved: PlayerButton[] = ['speed', 'scale', 'pip', 'cast', 'statistics'];

// The old interface saved the untouched bar together with unrelated layout changes.
// Remember the migration separately because subsequent layout saves replace the whole record.
export const migratePlayerButtons = (storage: Pick<Storage, 'getItem' | 'setItem'>) => {
    const key = 'custom-interface';
    const marker = 'player-buttons-v2';
    const saved = JSON.parse(storage.getItem(key) ?? '{}') ?? {};
    const untouched = Array.isArray(saved.removedButtons) && !saved.removedButtons.length &&
        JSON.stringify(saved.buttonOrder) === JSON.stringify(oldOrder);
    if ((saved.removedButtons === undefined && saved.buttonOrder === undefined) || (!storage.getItem(marker) && untouched)) {
        storage.setItem(key, JSON.stringify({ ...saved, removedButtons: defaultRemoved, buttonOrder: MOVABLE_BUTTON_IDS }));
    }
    if (!storage.getItem(marker)) storage.setItem(marker, '1');
};

// Run before customInterface takes its initial snapshot.
try {
    if (typeof window !== 'undefined') migratePlayerButtons(room);
} catch (error) {
    console.error('PlayerButtons', error);
}
