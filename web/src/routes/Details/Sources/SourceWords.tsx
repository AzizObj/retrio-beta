// Copyright (C) 2026 The Noir Authors

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import NOTES from '../Streams/notes';
import type { Note } from '../Streams/rightEpisode';
import readDescription from './readDescription';
import styles from './SourceWords.less';

type Props = {
    stream: Stream,
    addonName: string,
    // It stopped in the middle of a video not long ago.
    broken: boolean,
    // It is not the episode, or not all of it.
    note: Note | null,
};

const SourceWords = ({ stream, addonName, broken, note }: Props) => {
    const { t } = useTranslation();
    const { detail, side } = useMemo(() => readDescription(stream.description), [stream.description]);

    return (
        <div className={styles['words']} title={stream.description}>
            <div className={styles['name']} dir={'auto'}>{stream.name || addonName}</div>
            {detail.length > 0 ? <div className={styles['detail']}>{detail}</div> : null}
            {broken ? <div className={styles['note']}>{t('DETAILS_SOURCE_STOPPED')}</div> : null}
            {note !== null ? <div className={styles['note']}>{t(NOTES[note])}</div> : null}
            {side !== null ? <div className={styles['side']}><bdi dir={'ltr'}>{side}</bdi></div> : null}
            {typeof stream.externalUrl === 'string' ? <Icon className={styles['external']} name={'open-in-browser'} /> : null}
        </div>
    );
};

export default SourceWords;
