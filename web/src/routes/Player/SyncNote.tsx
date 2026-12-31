// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { languages } from 'stremio/common';
import { inOnePiece } from 'stremio/common/format';
import Button from 'stremio/components/Button';
import type { SyncNoteProps } from './useSubtitles.types';
import SyncWave from './SyncWave';
import styles from './SyncNote.less';

const WAITS = {
    sound: 'FILM_SYNC_SOUND',
    talk: 'FILM_SYNC_TALK',
};

const TITLES: Record<SyncNoteProps['state'], string> = {
    'preparing': 'FILM_PREPARING',
    'syncing': 'FILM_SYNCING',
    'later': 'FILM_SYNCING',
    'synced': 'FILM_SYNCED',
    'switched': 'FILM_SWITCHED',
    'in-sync': 'FILM_MATCH',
    'no-match': 'FILM_MISMATCH',
    'unsure': 'FILM_SYNC_UNSURE',
    'error': 'SUBTITLE_SYNC_FAILED',
};

const ACTIONS: Partial<Record<SyncNoteProps['state'], string>> = {
    synced: 'FILM_UNDO',
    switched: 'FILM_UNDO',
    error: 'TRY_AGAIN',
};

const NEXT = {
    inside: 'FILM_TAKE_INSIDE',
    other: 'FILM_TRY_NEXT',
};

// The one place for a sync: how far it is, what it waits for, and how it ended. It stays where it is all that time.
const SyncNote = ({ state, progress, wait, next, remaining, isStrangeVideo, track, parts, offset, act }: SyncNoteProps) => {
    const { t } = useTranslation();
    const isRunning = state === 'preparing' || state === 'syncing' || state === 'later';
    const isMissed = state === 'no-match' || state === 'unsure' || state === 'error';
    const action = next !== null ? NEXT[next] : ACTIONS[state];

    const getDetails = () => {
        if (state === 'syncing') return wait !== null ? t(WAITS[wait]) : null;
        if (state === 'later') return t('FILM_SYNC_LATER');
        if (state === 'synced') return parts && parts > 1 ? t('SUBTITLE_SYNC_DONE_PARTS', { count: parts }) : t('FILM_OFFSET', { seconds: inOnePiece((offset ?? 0) / 1000) });
        if (isStrangeVideo) return t('FILM_SYNC_STRANGE_VIDEO');
        if (next === 'inside') return t('FILM_SYNC_INSIDE');
        if (next === 'other') return t(remaining === 1 ? 'FILM_ONE_LEFT' : 'FILM_REMAINING', { total: remaining, language: languages.label(track.lang) });
        return null;
    };
    const details = getDetails();

    return (
        <div className={styles['note']} role={state === 'error' ? 'alert' : 'status'}>
            {isRunning ? <SyncWave className={styles['wave']} progress={progress ?? 0} /> : <i className={styles[isMissed ? 'missed' : 'done']} />}
            <div className={styles['message']}>
                <strong>{t(state === 'later' && wait !== null ? WAITS[wait] : TITLES[state])}</strong>
                {details !== null && <small>{details}</small>}
            </div>
            {/* Only the words are read out, not every step. */}
            {state === 'syncing' && progress !== null && <bdi aria-hidden={true}>{progress}%</bdi>}
            {action !== undefined && <Button className={styles['action']} onClick={act}>{t(action)}</Button>}
        </div>
    );
};

export default SyncNote;
