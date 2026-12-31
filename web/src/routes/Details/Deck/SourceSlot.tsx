// Copyright (C) 2026 The Noir Authors

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { formatSize } from 'stremio/common/format';
import Button from 'stremio/components/Button';
import NOTES from '../Streams/notes';
import readSource from '../Streams/readSource';
import { DOUBTFUL } from '../Streams/rightEpisode';
import useStreamsByAddon from '../Streams/useStreamsByAddon';
import type { Scales } from '../Streams/weigh';
import { getSources, splitSources } from '../Sources/getSources';
import styles from './SourceSlot.less';

type Props = {
    className?: string,
    streams: MetaDetails['streams'],
    // The one behind the play key. Null when the key goes on with the saved link of the last time, or has nothing.
    playing: Stream | null,
    // What each source is worth for the episode.
    scales: Scales,
    hasSavedLink: boolean,
    // The key plays the film from this computer.
    isKept: boolean,
    // The title itself is still on its way, so no add-on was asked yet.
    waiting: boolean,
    // The list of all the sources is open.
    open: boolean,
    onToggle: () => void,
};

// Says which source the play key starts, and opens the list with all the others.
const SourceSlot = ({ className, streams, playing, scales, hasSavedLink, isKept, waiting, open, onToggle }: Props) => {
    const { t } = useTranslation();
    const { groups, total, loadingCount } = useStreamsByAddon(streams);
    const facts = useMemo(() => playing !== null ? readSource(playing) : null, [playing]);
    const size = facts?.writtenSize ?? (facts !== null && facts.size !== null ? formatSize(facts.size) : null);
    const isSearching = waiting || loadingCount > 0;
    // The list puts away what can be another episode, so nobody counts on it here.
    const count = useMemo(() => {
        const getGrade = (stream: Stream) => scales.getWorth(stream).grade;
        return splitSources(getSources(groups, playing, getGrade), playing, getGrade).main.length;
    }, [groups, playing, scales]);
    const others = count - (playing !== null ? 1 : 0);
    // Nobody has a better one.
    const worth = playing !== null ? scales.getWorth(playing) : null;
    const note = worth !== null && worth.grade >= DOUBTFUL ? worth.note : null;

    const renderName = () => {
        if (facts !== null) {
            return facts.quality !== null ?
                <React.Fragment>
                    <span className={styles['quality']}>{facts.quality}</span>
                    {facts.release !== null ? <span className={styles['release']} dir={'auto'}>{facts.release}</span> : null}
                </React.Fragment>
                :
                <span className={styles['release']} dir={'auto'}>{playing?.name || t('DETAILS_THIS_SOURCE')}</span>;
        }
        if (isKept) return t('DETAILS_FROM_DEVICE');
        if (hasSavedLink) return t('DETAILS_LAST_SOURCE');
        return t(isSearching ? 'DETAILS_LOOKING_FOR_SOURCES' : total > 0 ? 'DETAILS_ALL_SOURCES' : 'DETAILS_NO_SOURCES');
    };

    return (
        <Button
            className={classNames(className, styles['slot'], { 'disabled': total === 0 })}
            title={playing?.description ?? undefined}
            aria-expanded={open}
            aria-disabled={total === 0}
            onClick={total > 0 ? onToggle : undefined}
        >
            <Icon className={styles['icon']} name={'tape'} />
            <div className={styles['words']}>
                <div className={styles['name']}>{renderName()}</div>
                {
                    note !== null ? <div className={classNames(styles['more'], styles['note'])}>{t(NOTES[note])}</div> : others > 0 || size !== null ?
                        <div className={styles['more']}>
                            {size !== null ? <span className={styles['size']}>{size}</span> : null}
                            {others > 0 ? <span className={styles['others']}>{t(playing !== null ? 'DETAILS_OTHER_COUNT' : 'DETAILS_SOURCES_COUNT', { count: others })}</span> : null}
                        </div>
                        :
                        null
                }
            </div>
            <Icon className={styles['arrow']} name={'chevron-down'} />
        </Button>
    );
};

export default SourceSlot;
