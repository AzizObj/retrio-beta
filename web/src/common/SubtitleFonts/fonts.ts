// Copyright (C) 2026 The Noir Authors

import { deleteFont, loadFonts, saveFont, type SubtitleFont } from './database';
import { createFontError, parseFont } from './parseFont';

const ID_PREFIX = 'custom-';

let fonts: SubtitleFont[] = [];
let loading: Promise<void> | null = null;
const faces = new Map<string, FontFace>();
const listeners = new Set<() => void>();

const setFonts = (next: SubtitleFont[]) => {
    fonts = next.sort((a, b) => a.fullName.localeCompare(b.fullName));
    listeners.forEach((listener) => listener());
};

// The id doubles as the CSS family name, so an imported font never clashes with an installed one.
const createId = async (buffer: ArrayBuffer) => {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
    return ID_PREFIX + Array.from(digest.slice(0, 12), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

const registerFace = async ({ id, data }: SubtitleFont) => {
    if (faces.has(id)) return;
    const face = new FontFace(id, data);
    await face.load();
    document.fonts.add(face);
    faces.set(id, face);
};

const load = () => {
    loading ??= loadFonts()
        .then(async (stored) => {
            const results = await Promise.allSettled(stored.map(registerFace));
            setFonts([...stored.filter((_, index) => results[index].status === 'fulfilled')]);
        })
        .catch((error) => {
            loading = null;
            console.error('SubtitleFonts', error);
        });
    return loading;
};

const importFont = async (file: File) => {
    await load();
    const data = await file.arrayBuffer();
    const { family, fullName } = parseFont(data, file.name);
    const id = await createId(data);
    const existing = fonts.find((font) => font.id === id);
    if (existing) return existing;

    const font = { id, family, fullName, data };
    await registerFace(font).catch(() => {
        throw createFontError('invalid');
    });
    await saveFont(font).catch((error) => {
        console.error('SubtitleFonts', error);
        unregisterFace(id);
        throw createFontError('storage');
    });
    // Ask the browser not to evict the fonts when the disk is low on space.
    navigator.storage?.persist?.().catch(() => { /* best effort */ });
    setFonts([...fonts, font]);
    return font;
};

const unregisterFace = (id: string) => {
    const face = faces.get(id);
    if (face) document.fonts.delete(face);
    faces.delete(id);
};

const removeFont = async (id: string) => {
    await deleteFont(id).catch((error) => {
        console.error('SubtitleFonts', error);
        throw createFontError('storage');
    });
    unregisterFace(id);
    setFonts(fonts.filter((font) => font.id !== id));
};

// A picture-in-picture window is a separate document with its own set of fonts.
const addFontToWindow = (font: SubtitleFont, target: Window & typeof globalThis) => {
    const face = new target.FontFace(font.id, font.data);
    target.document.fonts.add(face);
    face.load().catch((error) => console.error('SubtitleFonts', error));
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    load();
    return () => {
        listeners.delete(listener);
    };
};

const getFonts = () => fonts;

export { addFontToWindow, getFonts, importFont, removeFont, subscribe };
