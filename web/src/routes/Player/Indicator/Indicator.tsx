import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Transition } from 'stremio/components';
import { useBinaryState } from 'stremio/common';
import { inOnePiece } from 'stremio/common/format';
import styles from './Indicator.less';

type Property = {
    label: string,
    format: (value: number | string, t: TFunction) => string,
};

const VIDEO_SCALE_KEYS: Record<string, string> = {
    'contain': 'PLAYER_SCALE_FIT',
    'cover': 'PLAYER_SCALE_CROP',
    'fill': 'PLAYER_SCALE_STRETCH',
};

const PROPERTIES: Record<string, Property> = {
    'playbackSpeed': {
        label: 'PLAYBACK_SPEED',
        format: (value) => `${value}x`,
    },
    'subtitlesDelay': {
        label: 'SUBTITLES_DELAY',
        format: (value, t) => `${inOnePiece((Number(value) / 1000).toFixed(2))}${t('SECONDS_UNIT')}`,
    },
    'videoScale': {
        label: 'VIDEO_SCALE',
        format: (value, t) => t(VIDEO_SCALE_KEYS[String(value)] || String(value)),
    },
};
// These change only when somebody changes them.
const WATCHED = ['playbackSpeed', 'videoScale'];

type VideoState = Record<string, number | string>;

type Props = {
    className: string,
    videoState: VideoState,
    // The one that is shown everywhere else. The video knows only the part of it that was set by hand.
    subtitlesDelay: number,
    // How often it was moved by hand. A subtitle that comes with a saved delay is no move.
    delayMoves: number,
    disabled: boolean,
};

const Indicator = ({ className, videoState, subtitlesDelay, delayMoves, disabled }: Props) => {
    const { t } = useTranslation();
    const timeout = useRef<NodeJS.Timeout | null>(null);
    const prevVideoState = useRef<VideoState>(videoState);
    const initialized = useRef<Set<string>>(new Set());

    const [shown, show, hide] = useBinaryState(false);
    const [current, setCurrent] = useState<string | null>(null);

    const label = useMemo(() => {
        const property = current && PROPERTIES[current];
        return property && t(property.label);
    }, [current, t]);

    const value = useMemo(() => {
        const property = current && PROPERTIES[current];
        const value = current === 'subtitlesDelay' ? subtitlesDelay : current && videoState[current];
        return property && value !== null && value !== undefined && property.format(value, t);
    }, [current, subtitlesDelay, videoState, t]);

    const tell = useCallback((property: string) => {
        setCurrent(property);
        show();
        timeout.current && clearTimeout(timeout.current);
        timeout.current = setTimeout(hide, 1000);
    }, [show, hide]);

    const toldMoves = useRef(delayMoves);
    useEffect(() => {
        if (delayMoves === toldMoves.current) return;
        toldMoves.current = delayMoves;
        tell('subtitlesDelay');
    }, [delayMoves, tell]);

    useEffect(() => () => {
        timeout.current && clearTimeout(timeout.current);
    }, []);

    useEffect(() => {
        for (const property of WATCHED) {
            const prev = prevVideoState.current[property];
            const next = videoState[property];

            if (next && next !== prev) {
                if (!initialized.current.has(property)) {
                    initialized.current.add(property);
                } else {
                    tell(property);
                }
            }
        }

        prevVideoState.current = videoState;
    }, [videoState, tell]);

    return (
        <Transition when={shown && !disabled} name={'fade'} duration={300}>
            <div className={classNames(className, styles['indicator-container'])}>
                <div className={styles['indicator']}>
                    <div>{label} {value}</div>
                </div>
            </div>
        </Transition>
    );
};

export default Indicator;
