// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useToast from 'stremio/common/Toast/useToast';

// Where the player sends the sound when the computer has nothing to play it on.
const NOWHERE = 'null';
// Windows takes a moment to go from one device to the next.
const PATIENCE = 3 * 1000;

// A film without a sound looks broken. It is told that no speakers are there, and the sound comes by itself with them.
const useNoSound = (shell: Shell, isPlaying: boolean) => {
    const { t } = useTranslation();
    const toast = useToast();
    const [isNowhere, setIsNowhere] = useState(false);

    useEffect(() => {
        if (!shell.active) return;
        const onPropChange = ({ name, data }: { name: string, data: unknown }) => {
            if (name === 'current-ao') setIsNowhere(data === NOWHERE);
        };
        shell.on('mpv-prop-change', onPropChange);
        shell.send('mpv-observe-prop', 'current-ao');
        return () => shell.off('mpv-prop-change', onPropChange);
    }, [shell.active]);

    useEffect(() => {
        if (!isNowhere || !isPlaying) return;
        const timeout = setTimeout(() => {
            toast.show({ type: 'error', title: t('PLAYER_NO_SOUND'), message: t('PLAYER_NO_SOUND_HINT'), timeout: 10 * 1000 });
        }, PATIENCE);
        return () => clearTimeout(timeout);
    }, [isNowhere, isPlaying]);
};

export default useNoSound;
