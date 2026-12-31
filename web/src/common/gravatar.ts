// Copyright (C) 2017-2025 Smart code 203358507

const GRAVATAR_BASE_URL = 'https://gravatar.com/avatar';
const GRAVATAR_HASH_PATTERN = /^[0-9a-f]{64}$/;

export const getGravatarUrl = (hash?: string | null) => {
    if (!hash || !GRAVATAR_HASH_PATTERN.test(hash)) return null;

    return `${GRAVATAR_BASE_URL}/${hash}?s=512&r=g&d=404`;
};

export const getGravatarHashFromUrl = (value?: string) => {
    if (!value) return null;

    try {
        const url = new URL(value);
        const match = url.pathname.match(/^\/avatar\/([0-9a-f]{64})(?:\.[a-z]+)?$/i);
        if (url.protocol !== 'https:' || !/(^|\.)gravatar\.com$/.test(url.hostname) || !match) {
            return null;
        }

        return match[1].toLowerCase();
    } catch {
        return null;
    }
};

export const hashGravatarEmail = async (email: string) => {
    const normalizedEmail = email.trim().toLowerCase();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizedEmail));

    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};
