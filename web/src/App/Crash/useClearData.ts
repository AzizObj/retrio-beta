// Copyright (C) 2026 The Noir Authors

import { useCallback, useState } from 'react';
import { createBackup } from 'stremio/common/Backup/backup';
import downloadBackup from 'stremio/common/Backup/downloadBackup';
import { readSettings } from 'stremio/common/OnDevice';
import { room } from 'stremio/common/People/room';

// The download is made of this page, and must be written before the page goes away.
const SAVE_TIME = 1500;

const startEmpty = () => {
    room.clear();
    window.location.reload();
};

// Without an account there is no other copy of it. What is damaged can stop the copy too, and then the person says once more
// that all of it may go.
const useClearData = () => {
    const [isWithoutCopy, setWithoutCopy] = useState(false);

    const clear = useCallback(() => {
        if (isWithoutCopy) {
            startEmpty();
            return;
        }
        try {
            downloadBackup(createBackup(readSettings(), []));
        } catch (error) {
            console.error('Backup', error);
            setWithoutCopy(true);
            return;
        }
        setTimeout(startEmpty, SAVE_TIME);
    }, [isWithoutCopy]);

    return { clear, isWithoutCopy };
};

export default useClearData;
