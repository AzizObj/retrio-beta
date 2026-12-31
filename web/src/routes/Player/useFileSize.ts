// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';

// How big the file is that plays, in bytes. Null until the player knows it.
const useFileSize = (shell: Shell, stream: unknown): number | null => {
    const [size, setSize] = useState<number | null>(null);

    // The next video in the same player is another file, and the player tells its size a little later.
    useEffect(() => setSize(null), [stream]);

    useEffect(() => {
        if (!shell.active) return;
        const onPropChange = ({ name, data }: { name: string, data: unknown }) => {
            if (name === 'file-size') setSize(typeof data === 'number' && data > 0 ? data : null);
        };
        shell.on('mpv-prop-change', onPropChange);
        shell.send('mpv-observe-prop', 'file-size');
        return () => shell.off('mpv-prop-change', onPropChange);
    }, [shell.active]);

    return size;
};

export default useFileSize;
