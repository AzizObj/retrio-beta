// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import NOTES from '../../Details/Streams/notes';
import type { Note } from '../../Details/Streams/rightEpisode';
import styles from './SourceNote.less';

const DURATION = 8000;

type Props = {
    // What is wrong with the source. Null for one that is the right episode, or that the person took by hand.
    note: Note | null,
    videoId: string | undefined,
};

// Says once that nobody has a source which is this episode for sure. After a source that stopped, the word about the new one says it.
const DoubtNote = ({ note, videoId }: Props) => {
    const { t } = useTranslation();
    const { state } = useLocation();
    const [seen, setSeen] = useState<string | null>(null);
    const open = note !== null && videoId !== undefined && seen !== videoId && state?.isOtherSource !== true;

    useEffect(() => {
        if (!open) return;
        const timeout = setTimeout(() => setSeen(videoId), DURATION);
        return () => clearTimeout(timeout);
    }, [open, videoId]);

    if (note === null || !open) {
        return null;
    }

    return (
        <div className={styles['source-note']} role={'status'}>
            <img src={require('../art/moment-sync-no-match.svg')} alt={''} />
            <div>
                <strong>{t(NOTES[note])}</strong>
                <small>{t('WATCH_NO_SURE_SOURCE')}</small>
            </div>
        </div>
    );
};

export default DoubtNote;
