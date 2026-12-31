// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const ReactDOM = require('react-dom');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const debounce = require('lodash.debounce');
const { useTranslation } = require('react-i18next');
const { default: useRouteFocused } = require('stremio/common/useRouteFocused');
const { getInterfaceScale } = require('stremio/common/interfaceScale');
const { Button, Slider } = require('stremio/components');
const formatTime = require('./formatTime');
const { formatShortTime } = formatTime;
const { default: TimeLabel } = require('./TimeLabel');
const { default: partOf } = require('./partOf');
const styles = require('./styles');

const formatLiveDelay = (delay) => `−${formatTime(Math.max(0, delay)).replace(/^00:/, '').replace(/^0(?=\d:)/, '')}`;

// Longer than the app itself tries, so the bar never stays for a picture that nobody makes.
const LONGEST_WAIT = 30000;

const doNothing = () => undefined;
const unsubscribeWhileHidden = () => doNothing;

const SeekBar = ({ className, clock, time, duration, hidden, onSeekRequested, onPlayRequested, parts, preview, onPictureAwaited, playbackSpeed, live, liveTiming, seekable, paused, buffering, compact }) => {
    const position = React.useSyncExternalStore(hidden ? unsubscribeWhileHidden : clock.subscribe, clock.read);
    const buffered = position?.buffered;
    const format = formatShortTime;
    const { t } = useTranslation();
    const minimum = live && seekable ? liveTiming.start : 0;
    const maximum = live ? seekable ? liveTiming.end : 100 : duration;
    const disabled = !seekable || !Number.isFinite(time ?? position?.time) || !Number.isFinite(maximum) || maximum <= minimum;
    const routeFocused = useRouteFocused();
    const sliderRef = React.useRef(null);
    const [seekTime, setSeekTime] = React.useState(null);
    const [sliding, setSliding] = React.useState(false);
    const [hover, setHover] = React.useState(null);
    const askPreview = preview?.ask;
    const displayedTime = seekTime ?? time ?? position?.time ?? null;
    const behindLive = live && seekable && Number.isFinite(displayedTime) && maximum - displayedTime > liveTiming.tolerance;
    const currentTime = live && !behindLive ? maximum : displayedTime;

    const resetTimeDebounced = React.useMemo(() => debounce(() => {
        setSeekTime(null);
    }, 1500), []);
    const onSlide = React.useCallback((time) => {
        resetTimeDebounced.cancel();
        setHover(null);
        setSliding(true);
        setSeekTime(time);
    }, [resetTimeDebounced]);
    const onMouseMove = React.useCallback((event) => {
        if (disabled || sliderRef.current === null) {
            return;
        }

        const { x, y, width } = sliderRef.current.getBoundingClientRect();
        const position = Math.min(Math.max((event.clientX - x) / width, 0), 1);
        const scale = getInterfaceScale();
        const time = minimum + position * (maximum - minimum);
        setHover({ time, x: (x + position * width) / scale, y: y / scale, position });
        askPreview?.(time);
    }, [disabled, minimum, maximum, askPreview]);
    const onMouseLeave = React.useCallback(() => {
        setHover(null);
        askPreview?.(null);
    }, [askPreview]);
    const picture = hover !== null && preview?.available && !live ? preview.pictureAt(hover.time) : null;
    // The frame is there at once, and the picture comes into it. Without a picture to wait for, the time stands alone.
    const withPicture = picture !== null;
    const loading = withPicture && preview.loadingAt(hover.time);
    const resting = hover !== null;
    const awaited = React.useRef(false);
    React.useEffect(() => {
        if (loading === awaited.current) return;
        awaited.current = loading;
        onPictureAwaited?.(loading, !loading && resting);
    }, [loading, resting, onPictureAwaited]);
    React.useEffect(() => {
        if (!loading) return;
        const enough = setTimeout(() => onPictureAwaited?.(false, false), LONGEST_WAIT);
        return () => clearTimeout(enough);
    }, [loading, hover?.time, onPictureAwaited]);
    // Pictures can be possible again while the mouse rests, and then nobody has asked for the one under it.
    const restsAt = React.useRef(null);
    restsAt.current = hover?.time ?? null;
    React.useEffect(() => {
        if (restsAt.current !== null) askPreview?.(restsAt.current);
    }, [askPreview]);
    React.useEffect(() => () => onPictureAwaited?.(false, false), [onPictureAwaited]);
    const pointing = hover !== null && !sliding && !disabled;
    // The cassette itself goes with the mouse. The small player and the live bar have none, and show a line there.
    const hasCassette = !live && !compact;
    const part = hover === null || live ? null : partOf(hover.time, parts);
    const onComplete = React.useCallback((time) => {
        resetTimeDebounced();
        setSliding(false);
        setSeekTime(time);
        if (typeof onSeekRequested === 'function') {
            onSeekRequested(time);
        }
    }, [onSeekRequested, resetTimeDebounced]);
    const goLive = () => {
        if (disabled) return;
        onComplete(maximum);
        if (typeof onPlayRequested === 'function') onPlayRequested();
    };
    React.useLayoutEffect(() => {
        if (!routeFocused || disabled || hidden) {
            resetTimeDebounced.cancel();
            setSliding(false);
            setSeekTime(null);
            setHover(null);
        }
    }, [routeFocused, disabled, hidden, resetTimeDebounced]);
    React.useEffect(() => {
        return () => {
            resetTimeDebounced.cancel();
        };
    }, [resetTimeDebounced]);
    return (
        <div className={classnames(className, styles['seek-bar-container'], { [styles['compact']]: compact, 'active': seekTime !== null })}>
            <div className={styles['label']}>
                {
                    live ?
                        behindLive ? <span dir={'ltr'}>{formatLiveDelay(maximum - displayedTime)}</span> :
                            <div className={classnames({ [styles['at-live']]: paused === false && !buffering })}>
                                <div className={styles['live-badge-label']}>{t('PLAYER_LIVE')}</div>
                            </div>
                        :
                        format(currentTime)
                }
            </div>
            <div ref={sliderRef} className={styles['slider-wrapper']} hidden={live && !seekable} onMouseMove={onMouseMove} onMouseLeave={onMouseLeave}>
                <Slider
                    className={styles['slider']}
                    tape={!live}
                    leavesArrows={true}
                    hideHandle={compact}
                    pointed={pointing && hasCassette ? hover.time : null}
                    label={t('UI_PLAYER_SEEK')}
                    valueText={format(currentTime)}
                    value={
                        !disabled ?
                            currentTime
                            :
                            live ?
                                maximum
                                :
                                0
                    }
                    buffered={
                        live ?
                            null
                            :
                            buffered
                    }
                    minimumValue={minimum}
                    maximumValue={maximum}
                    disabled={disabled}
                    onSlide={onSlide}
                    onComplete={onComplete}
                    parts={parts}
                />
                {
                    pointing ?
                        <>
                            {hasCassette ? null : <div className={styles['tick']} style={{ insetInlineStart: hover.position * 100 + '%' }} />}
                            {ReactDOM.createPortal(
                                <div className={styles['seek-tooltip']} style={{ left: `${hover.x}px`, top: `${hover.y}px` }}>
                                    {
                                        withPicture ?
                                            <div className={styles['picture']} style={{ insetInlineStart: `calc(50% + clamp(7.467rem - ${hover.x}px, 0px, 100vw - 7.467rem - ${hover.x}px) - 6.4rem)` }}>
                                                {typeof picture === 'string' && <img key={picture} className={styles['image']} src={picture} alt={''} />}
                                                {loading && <div className={styles['loading']} />}
                                            </div>
                                            :
                                            null
                                    }
                                    <div className={styles['time']}>
                                        {part !== null ? <span className={styles['part']}>{t(part)}</span> : null}
                                        {live ? maximum - hover.time <= liveTiming.tolerance ? t('PLAYER_LIVE') : formatLiveDelay(maximum - hover.time) : format(hover.time)}
                                    </div>
                                </div>,
                                sliderRef.current?.ownerDocument.body ?? document.body
                            )}
                        </>
                        :
                        null
                }
            </div>
            {live ?
                <div className={styles['live-action']}>
                    {seekable && (behindLive || paused) && <Button className={styles['go-live']} role={'button'} onClick={goLive}>{t('PLAYER_GO_LIVE', { defaultValue: 'Go live' })}</Button>}
                </div>
                : <TimeLabel duration={duration} currentTime={currentTime} playbackSpeed={playbackSpeed} />}
        </div>
    );
};

SeekBar.propTypes = {
    className: PropTypes.string,
    clock: PropTypes.object.isRequired,
    hidden: PropTypes.bool,
    time: PropTypes.number,
    duration: PropTypes.number,
    onSeekRequested: PropTypes.func,
    onPlayRequested: PropTypes.func,
    parts: PropTypes.array,
    preview: PropTypes.shape({
        available: PropTypes.bool,
        pictureAt: PropTypes.func,
        loadingAt: PropTypes.func,
        ask: PropTypes.func,
    }),
    onPictureAwaited: PropTypes.func,
    playbackSpeed: PropTypes.number,
    live: PropTypes.bool,
    liveTiming: PropTypes.shape({ start: PropTypes.number, end: PropTypes.number, tolerance: PropTypes.number }),
    seekable: PropTypes.bool,
    paused: PropTypes.bool,
    buffering: PropTypes.bool,
    compact: PropTypes.bool
};

module.exports = SeekBar;
