// Copyright (C) 2026 The Noir Authors

import { useEffect, useMemo, useRef } from 'react';

type Listening = [name: string, listener: Parameters<Shell['on']>[1]][];

// Gives the shell to the video, and notes what the video listens to.
const noteListeners = (shell: Shell, listening: Listening): Shell => ({
    ...shell,
    on: (name, listener) => {
        listening.push([name, listener]);
        shell.on(name, listener);
    },
});

const stopListening = ({ off }: Shell, listening: Listening) => {
    listening.splice(0).forEach(([name, listener]) => off(name, listener));
};

// The video never says that it is done with the shell, so the player does when it closes. Without that, the video of
// every film before goes on listening to each word about this one.
const useShellTransport = (shell: Shell) => {
    const listening = useRef<Listening>([]);
    const current = useRef(shell);
    current.current = shell;

    useEffect(() => () => stopListening(current.current, listening.current), []);

    return useMemo(() => shell.active ? noteListeners(shell, listening.current) : null, [shell]);
};

export { noteListeners, stopListening };
export default useShellTransport;
