// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import { onVault } from './key';

const NAME = 'mdblist-key';

type Secret = {
    name: string,
    value: string | null,
};

const useKeyVault = ({ on, off, send }: Shell) => {
    useEffect(() => {
        const onSecret = ({ name, value }: Secret) => {
            if (name === NAME) onVault(value, (key) => send('save-secret', { name, value: key }));
        };
        on('secret', onSecret);
        send('read-secret', NAME);
        return () => off('secret', onSecret);
    }, [on, off, send]);
};

export default useKeyVault;
