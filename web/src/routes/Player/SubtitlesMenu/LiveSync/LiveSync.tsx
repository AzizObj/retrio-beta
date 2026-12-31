import React, { forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, MouseEvent } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { Button, TextInput } from 'stremio/components';
import { useInterval, useTimeout } from 'stremio/common';
import { inOnePiece } from 'stremio/common/format';
import type { PlaybackClock } from '../../playbackClock';
import type { RawSubtitle } from './types';
import SubtitleLine from './SubtitleLine';
import useSubtitleSearch from './useSubtitleSearch';
import styles from './LiveSync.less';

const DELAY_STEP = 0.25;
const SELECTED_TIMEOUT = 3000;

type Props = {
    className?: string;
    subtitles: RawSubtitle[];
    clock: PlaybackClock;
    offsetAt: (time: number | null) => number;
    delay: number;
    onDelayChanged: (value: number) => void;
    onClose: () => void;
};

const preventMenuClose = (event: MouseEvent) => {
    // @ts-expect-error: custom property used by Player to prevent menu close on outside click
    event.nativeEvent.liveSyncMenuClosePrevented = true;
};

const scrollToCenter = (container: HTMLDivElement, el: HTMLDivElement, behavior: ScrollBehavior = 'instant') => {
    container.scrollTo({
        top: el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2,
        behavior,
    });
};

const LiveSyncSubtitlesModal = memo(forwardRef<HTMLDivElement, Props>(({ className, subtitles, clock, offsetAt, delay: manualDelay, onDelayChanged, onClose }: Props, ref) => {
    const time = React.useSyncExternalStore(clock.subscribe, clock.time);
    const offset = offsetAt(time);
    const videoTime = (time ?? 0) + offset;
    const delay = manualDelay + offset;
    const { t } = useTranslation();
    const subtitlesContainerRef = useRef<HTMLDivElement>(null);
    const currentLineRef = useRef<HTMLDivElement | null>(null);
    const hasScrolledRef = useRef(false);
    const matchRefs = useRef<Map<number, HTMLDivElement>>(new Map());

    const [selectedStartTime, setSelectedStartTime] = useState<number | null>(null);
    const selectedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const {
        search, matchIndex, matchIndices, matchSet, currentMatchIdx, scrollVersion,
        handleSearchChange, handleSearchKeyDown,
    } = useSubtitleSearch(subtitles);

    // The clock ticks all the time, and a film has thousands of lines: they are drawn again only when another one is said.
    const subtitleTime = videoTime - delay;
    const currentLines = subtitles?.flatMap(({ startTime, endTime }, index) => startTime <= subtitleTime && endTime >= subtitleTime ? [index] : []).join();
    const enrichedSubtitles = useMemo(() => {
        const current = new Set(currentLines?.split(',').map(Number));
        return subtitles?.map((line, index) => ({
            ...line,
            isCurrent: currentLines !== '' && current.has(index),
            selected: selectedStartTime === line.startTime,
            match: matchSet.has(index),
            currentMatch: index === currentMatchIdx,
        }));
    }, [subtitles, currentLines, selectedStartTime, matchSet, currentMatchIdx]);

    const delaySeconds = useMemo(() => {
        return delay !== null && !isNaN(delay) ? delay / 1000 : 0;
    }, [delay]);

    const localDelaySeconds = useRef(delaySeconds);
    const interval = useInterval(100);
    const timeout = useTimeout(250);

    const cancelDelayAdjustment = () => {
        interval.cancel();
        timeout.cancel();
    };

    const videoTimeRef = useRef(videoTime);
    videoTimeRef.current = videoTime;
    const handleLineSelect = useCallback((startTime: number) => {
        setSelectedStartTime(startTime);
        onDelayChanged(Math.round(videoTimeRef.current - startTime));

        if (selectedTimerRef.current) clearTimeout(selectedTimerRef.current);
        selectedTimerRef.current = setTimeout(() => setSelectedStartTime(null), SELECTED_TIMEOUT);
    }, [onDelayChanged]);

    useEffect(() => {
        return () => {
            if (selectedTimerRef.current) clearTimeout(selectedTimerRef.current);
        };
    }, []);

    const updateDelay = useCallback((delta: number) => {
        onDelayChanged(Math.round((localDelaySeconds.current + delta) * 1000));
    }, [onDelayChanged]);

    const handleDelayDecrementMouseDown = useCallback(() => {
        cancelDelayAdjustment();
        timeout.start(() => interval.start(() => updateDelay(-DELAY_STEP)));
    }, [updateDelay]);

    const handleDelayDecrementMouseUp = useCallback(() => {
        cancelDelayAdjustment();
        updateDelay(-DELAY_STEP);
    }, [updateDelay]);

    const handleDelayIncrementMouseDown = useCallback(() => {
        cancelDelayAdjustment();
        timeout.start(() => interval.start(() => updateDelay(DELAY_STEP)));
    }, [updateDelay]);

    const handleDelayIncrementMouseUp = useCallback(() => {
        cancelDelayAdjustment();
        updateDelay(DELAY_STEP);
    }, [updateDelay]);

    useEffect(() => {
        localDelaySeconds.current = delaySeconds;
    }, [delaySeconds]);

    const searchPlaceholder = matchIndices.length > 0
        ? `${t('SEARCH')} (${(matchIndex % matchIndices.length) + 1}/${matchIndices.length})`
        : t('SEARCH');

    const handleLineRef = useCallback((index: number, el: HTMLDivElement | null, isCurrent: boolean, isMatch: boolean) => {
        if (isCurrent && el) currentLineRef.current = el;
        if (isMatch && el) matchRefs.current.set(index, el);
    }, []);

    // Scroll to current subtitle line once on mount
    useLayoutEffect(() => {
        if (hasScrolledRef.current) return;
        const container = subtitlesContainerRef.current;
        const el = currentLineRef.current;
        if (container && el) {
            scrollToCenter(container, el, 'instant');
            hasScrolledRef.current = true;
        }
    }, [subtitles]);

    // Scroll to search match only on user action (typing or Enter)
    useLayoutEffect(() => {
        if (scrollVersion === 0 || currentMatchIdx < 0) return;
        const container = subtitlesContainerRef.current;
        const el = matchRefs.current.get(currentMatchIdx);
        if (container && el) {
            scrollToCenter(container, el);
        }
    }, [scrollVersion]);

    const lines = useMemo(() => enrichedSubtitles?.map((line, index) => (
        <SubtitleLine
            key={index}
            index={index}
            {...line}
            onSelect={handleLineSelect}
            onMouseDown={preventMenuClose}
            onLineRef={handleLineRef}
        />
    )), [enrichedSubtitles, handleLineSelect, handleLineRef]);

    return (
        <div ref={ref} className={classNames(className, styles['live-sync-overlay'])}>
            <div className={styles['panel']} onMouseDown={preventMenuClose}>
                <div className={styles['header']}>
                    <div className={styles['heading']}>
                        <div className={styles['title']}>{t('SUBTITLES_LIVE_SYNC')}</div>
                        <div className={styles['sub-title']}>{t('SUBTITLES_LIVE_SYNC_SUBTITLE')}</div>
                    </div>
                    <Button className={styles['close-button']} title={t('BUTTON_CLOSE')} onClick={onClose}>
                        <Icon className={styles['close-icon']} name={'close'} />
                    </Button>
                </div>
                <div className={styles['controls']}>
                    <div className={styles['delay-control']}>
                        <div className={styles['delay-label']}>{t('DELAY')}</div>
                        <Button
                            className={styles['delay-button']}
                            aria-label={t('SETTINGS_SHORTCUT_DECREASE_SUB_DELAY')}
                            onClick={(event) => { if (!event.detail) updateDelay(-DELAY_STEP); }}
                            onMouseDown={handleDelayDecrementMouseDown}
                            onMouseUp={handleDelayDecrementMouseUp}
                            onMouseLeave={cancelDelayAdjustment}
                        >
                            <Icon className={styles['delay-icon']} name={'remove'} />
                        </Button>
                        <div className={styles['delay-value']} dir={'auto'}>{inOnePiece(delaySeconds.toFixed(2))}{t('SECONDS_UNIT')}</div>
                        <Button
                            className={styles['delay-button']}
                            aria-label={t('SETTINGS_SHORTCUT_INCREASE_SUB_DELAY')}
                            onClick={(event) => { if (!event.detail) updateDelay(DELAY_STEP); }}
                            onMouseDown={handleDelayIncrementMouseDown}
                            onMouseUp={handleDelayIncrementMouseUp}
                            onMouseLeave={cancelDelayAdjustment}
                        >
                            <Icon className={styles['delay-icon']} name={'add'} />
                        </Button>
                    </div>
                    <label className={styles['search-container']} title={t('SEARCH')}>
                        <TextInput
                            className={styles['search-input']}
                            type={'text'}
                            placeholder={searchPlaceholder}
                            value={search}
                            onChange={handleSearchChange}
                            onKeyDown={handleSearchKeyDown}
                        />
                        <Icon className={styles['search-icon']} name={'search'} />
                    </label>
                </div>
                <div ref={subtitlesContainerRef} className={styles['subtitles-container']}>
                    {lines}
                </div>
            </div>
        </div>
    );
}));

LiveSyncSubtitlesModal.displayName = 'LiveSyncSubtitlesModal';

export default LiveSyncSubtitlesModal;
