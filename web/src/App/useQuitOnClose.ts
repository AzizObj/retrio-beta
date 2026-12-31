// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import { useMatch, useNavigate } from 'react-router';
import { usePlatform } from 'stremio/common';

// Enough for the library to reach the account. The window is gone by then, so nobody waits for it.
const SAVE_TIME = 2000;

// Closes the app with its window. It leaves the player first: that saves the place, and moves the title on when the
// episode is over. The other devices of the person would go on from an old place without it.
const useQuitOnClose = (enabled: boolean) => {
    const { shell } = usePlatform();
    const navigate = useNavigate();
    const isPlayer = useMatch('/player/*') !== null;
    const closing = enabled && shell.state.windowClosed;

    useEffect(() => {
        if (!closing) return;

        if (isPlayer) navigate('/', { replace: true });
        const timeout = setTimeout(() => shell.send('quit'), isPlayer ? SAVE_TIME : 0);
        // The window can come back before the end.
        return () => clearTimeout(timeout);
    }, [closing]);
};

export default useQuitOnClose;
