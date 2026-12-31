// Copyright (C) 2026 The Noir Authors

// A name or a number of a computer, its port and a path. "https//films" is a beginning with a mistake in it, and no computer.
const WITHOUT_BEGINNING = /^(?:\[[\da-f:]+\]|[^\s/:?#@[\]]+)(?::\d+)?(?:[?#]|\/(?!\/)|$)/i;

// The address of a server as a person types it, with or without "http://". Null when it is not one.
const readServerUrl = (text: string): string | null => {
    const address = text.trim();
    const isWhole = address.includes('://');
    if (!isWhole && !WITHOUT_BEGINNING.test(address)) return null;
    try {
        const { protocol, href } = new URL(isWhole ? address : `http://${address}`);
        return protocol === 'http:' || protocol === 'https:' ? href : null;
    } catch {
        return null;
    }
};

export default readServerUrl;
