// Copyright (C) 2026 The Noir Authors

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import useStreamsByAddon from '../Streams/useStreamsByAddon';
import { getSources } from './getSources';
import type { Source } from './getSources';
import readDescription from './readDescription';
import styles from './SourceLine.less';

type Props = {
    className?: string,
    streams: MetaDetails['streams'],
    // The one behind the main button. Null when the button goes on with the saved link of the last time.
    playing: Stream | null,
    // The button plays the film from this computer.
    isKept: boolean,
    // The list of all the sources is open next to it.
    open: boolean,
    onToggle: () => void,
};

const SPACES = /\s+/g;

// The words of the addon in one line: what it calls the source, how big it is, and the rest for as long as it fits.
const getWords = ({ stream, addonName }: Source): string => {
    const { detail, side } = readDescription(stream.description);
    const name = (stream.name || addonName).replace(SPACES, ' ').trim();
    return [name, side, detail].filter((word) => typeof word === 'string' && word.length > 0).join(' · ');
};

// Says what the main button plays before anybody presses it, and leads to all the other sources. Its place is taken
// from the start, so the buttons above it never move when the sources arrive.
const SourceLine = ({ className, streams, playing, isKept, open, onToggle }: Props) => {
    const { t } = useTranslation();
    const { groups, total } = useStreamsByAddon(streams);
    const source = useMemo(() => getSources(groups, playing).find(({ stream }) => stream === playing) ?? null, [groups, playing]);
    const words = useMemo(() => isKept ? t('DOWNLOADS_HERE') : source !== null ? getWords(source) : null, [isKept, source, t]);
    const others = total - (source !== null ? 1 : 0);

    return (
        <div className={classNames(className, styles['source-line'])}>
            {words !== null ? <div className={styles['words']} dir={'auto'} title={source?.stream.description}>{words}</div> : null}
            {
                others > 0 ?
                    <Button className={styles['others']} aria-expanded={open} onClick={onToggle}>
                        <div className={styles['label']}>{t(source !== null ? 'DETAILS_OTHER_SOURCES' : 'DETAILS_ALL_SOURCES')} · {others}</div>
                        <Icon className={styles['arrow']} name={'chevron-forward'} />
                    </Button>
                    :
                    null
            }
        </div>
    );
};

export default SourceLine;
