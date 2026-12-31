// Copyright (C) 2026 The Noir Authors

type PreparedFilm = {
    url: string,
    // In bytes. Null when it does not open.
    size: number | null,
};

// The next page often asks for the same film at once, and then the shell goes on with it without a break.
const LAST_MOMENT = 1000;

// The shell has one film ready at a time, so only whoever asked last may tell it to stop.
let lastWish: symbol | null = null;

// The address of a film that can get ready. A torrent asks many people for its film, so it waits until somebody presses
// play, and the engine asks for a film with the headers of its add-on each time anew.
const getFilmAddress = ({ url, behaviorHints }: Stream): string | null => {
    return typeof url === 'string' && /^https?:/i.test(url) && !behaviorHints?.proxyHeaders ? url : null;
};

// Asks the shell to have a film ready at a time, in milliseconds. It tells the size of the film as soon as it opens,
// and again while it keeps it. Returns what ends it.
const prepareFilm = (shell: Shell, address: string, time = 0, onOpened?: (size: number | null) => void) => {
    const wish = Symbol(address);
    const onPrepared = ({ url, size }: PreparedFilm) => {
        if (url === address) onOpened?.(size);
    };
    lastWish = wish;
    shell.on('film-prepared', onPrepared);
    shell.send('prepare-film', { url: address, time: time / 1000 });
    return () => {
        shell.off('film-prepared', onPrepared);
        setTimeout(() => {
            if (lastWish === wish) shell.send('prepare-film', { url: null });
        }, LAST_MOMENT);
    };
};

export { getFilmAddress };
export default prepareFilm;
