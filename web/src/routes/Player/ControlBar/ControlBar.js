// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const ReactDOM = require('react-dom');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { useTranslation } = require('react-i18next');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { Button } = require('stremio/components');
const SeekBar = require('./SeekBar');
const VolumeSlider = require('./VolumeSlider');
const styles = require('./styles');
const { usePlatform } = require('stremio/common');

// These stand next to the play button and the volume. All the other tools are one row at the end of the bar.
const PLACED_TOOLS = ['previous', 'next', 'volume', 'rewind', 'forward'];

const ControlBar = React.forwardRef(({
    className,
    paused,
    time,
    duration,
    clock,
    hidden,
    heading,
    volume,
    muted,
    playbackSpeed,
    parts,
    seekPreview,
    onPictureAwaited,
    onPlayRequested,
    onPauseRequested,
    onVolumeChangeRequested,
    onSeekRequested,
    seekStep,
    tools,
    activeMenu,
    live,
    liveTiming,
    seekable,
    buffering,
    menusHidden,
    container,
    onTouchEnd,
    ...props
}, ref) => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const onPlayPauseButtonMouseDown = React.useCallback((event) => {
        event.nativeEvent.liveSyncMenuClosePrevented = true;
    }, []);
    const onPlayPauseButtonClick = React.useCallback(() => {
        if (paused) {
            if (typeof onPlayRequested === 'function') {
                onPlayRequested();
            }
        } else {
            if (typeof onPauseRequested === 'function') {
                onPauseRequested();
            }
        }
    }, [paused, onPlayRequested, onPauseRequested]);
    const toolButton = ({ id, icon, label, value, menu, disabled, loading, inUse, onClick }) => {
        const jump = id === 'rewind' || id === 'forward';
        return (
            <Button
                key={id}
                className={classnames(styles['key'], { [styles['in-use']]: inUse, [styles['jump']]: jump })}
                aria-label={label}
                title={value ? label + ' · ' + value : label}
                disabled={disabled}
                aria-disabled={disabled}
                aria-expanded={menu ? menu === activeMenu : undefined}
                aria-busy={loading}
                tabIndex={disabled ? -1 : 0}
                onMouseDown={menu ? (event) => { event.nativeEvent[`${menu}MenuClosePrevented`] = true; } : undefined}
                onClick={disabled ? undefined : onClick}
            >
                <Icon className={styles['icon']} name={icon} />
                {jump && <span className={styles['seconds']}>{seekStep / 1000}</span>}
            </Button>
        );
    };
    const placedTool = (placed) => tools.filter(({ id }) => id === placed).map(toolButton);
    const playButton = (
        <Button
            className={classnames(styles['key'], styles['play'], { [styles['buffering']]: buffering })}
            disabled={typeof paused !== 'boolean'}
            aria-label={paused ? t('PLAYER_PLAY') : t('PLAYER_PAUSE')}
            onMouseDown={onPlayPauseButtonMouseDown}
            onClick={onPlayPauseButtonClick}
        >
            <Icon className={styles['icon']} name={typeof paused !== 'boolean' || paused ? 'play' : 'pause'} />
        </Button>
    );
    const hasVolume = tools.some(({ id }) => id === 'volume');
    const volumeSlider = (
        hasVolume && !platform.isMobile ?
            <VolumeSlider
                className={styles['volume-slider']}
                volume={volume}
                muted={muted}
                onVolumeChangeRequested={onVolumeChangeRequested}
            />
            : null
    );
    const controlBar = (
        <div ref={ref} {...props} onTouchStart={props.onMouseOver} onTouchMove={props.onMouseMove} onTouchEnd={onTouchEnd} className={classnames(className, styles['control-bar-container'], { [styles['mini']]: menusHidden })}>
            <SeekBar
                clock={clock}
                hidden={hidden}
                time={time}
                duration={duration}
                onSeekRequested={onSeekRequested}
                parts={parts}
                preview={seekPreview}
                onPictureAwaited={onPictureAwaited}
                playbackSpeed={playbackSpeed}
                live={live}
                liveTiming={liveTiming}
                paused={paused}
                onPlayRequested={onPlayRequested}
                seekable={seekable}
                buffering={buffering}
                compact={menusHidden}
            />
            <div className={styles['row']}>
                {!menusHidden && <div className={styles['heading']}>
                    <h1 dir={'auto'}>{heading.title}</h1>
                    {heading.subtitle.length > 0 && <p>{heading.subtitle.map((part, index) => <span key={index} dir={index === heading.subtitle.length - 1 ? 'auto' : undefined}>{part}</span>)}</p>}
                </div>}
                <div className={styles['transport']} dir={'ltr'}>
                    {placedTool('previous')}
                    {placedTool('rewind')}
                    {playButton}
                    {placedTool('forward')}
                    {placedTool('next')}
                </div>
                <div className={styles['tools']}>
                    {hasVolume && <div className={styles['volume']} dir={'ltr'}>
                        {placedTool('volume')}
                        {volumeSlider}
                    </div>}
                    {tools.filter(({ id }) => !PLACED_TOOLS.includes(id)).map(toolButton)}
                </div>
            </div>
        </div>
    );
    return container ? ReactDOM.createPortal(controlBar, container) : controlBar;
});

ControlBar.propTypes = {
    className: PropTypes.string,
    paused: PropTypes.bool,
    time: PropTypes.number,
    duration: PropTypes.number,
    clock: PropTypes.object.isRequired,
    hidden: PropTypes.bool,
    heading: PropTypes.object,
    volume: PropTypes.number,
    muted: PropTypes.bool,
    playbackSpeed: PropTypes.number,
    parts: PropTypes.array,
    seekPreview: PropTypes.shape({
        available: PropTypes.bool,
        pictureAt: PropTypes.func,
        ask: PropTypes.func,
    }),
    onPictureAwaited: PropTypes.func,
    onPlayRequested: PropTypes.func,
    onPauseRequested: PropTypes.func,
    onVolumeChangeRequested: PropTypes.func,
    onSeekRequested: PropTypes.func,
    seekStep: PropTypes.number,
    tools: PropTypes.array,
    activeMenu: PropTypes.string,
    live: PropTypes.bool,
    liveTiming: PropTypes.object,
    seekable: PropTypes.bool,
    buffering: PropTypes.bool,
    menusHidden: PropTypes.bool,
    container: PropTypes.object,
    onMouseOver: PropTypes.func,
    onMouseMove: PropTypes.func,
    onTouchEnd: PropTypes.func,
};

module.exports = ControlBar;
