// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { Button } = require('stremio/components');
const styles = require('./styles');
const { useTranslation } = require('react-i18next');
const { asName, formatEpisode, getEpisodeName } = require('stremio/common/format');
const { getSeenCredits, getSecondsLeft } = require('./countdown');

const NextVideoPopup = ({ className, metaItem, nextVideo, isEpg, clock, duration, playbackSpeed, closing, onDismiss, onNextVideoRequested }) => {
    const { t } = useTranslation();
    const videoTime = React.useSyncExternalStore(clock.subscribe, clock.time);
    const dismissButtonRef = React.useRef(null);
    const watchNowButtonRef = React.useRef(null);
    const lastTime = React.useRef(null);
    const seen = React.useRef(0);
    const [count, setCount] = React.useState({ left: null, all: 1 });
    const requestedRef = React.useRef(false);
    const speed = playbackSpeed > 0 ? playbackSpeed : 1;

    React.useLayoutEffect(() => {
        if (isEpg || typeof videoTime !== 'number') return;
        const outro = closing?.from ?? null;
        seen.current = getSeenCredits({ time: videoTime, lastTime: lastTime.current, outro, seen: seen.current, speed });
        lastTime.current = videoTime;
        const left = getSecondsLeft({ time: videoTime, duration: duration ?? null, outro, seen: seen.current, creditsSeconds: closing?.seconds ?? 0, speed });
        setCount((count) => count.left === left ? count : { left, all: count.left === null || left > count.left ? Math.max(1, left) : count.all });
        // Without credits the video plays to its end, and the end itself opens the next one.
        if (outro !== null && videoTime >= outro && left === 0 && !requestedRef.current) {
            requestedRef.current = true;
            onNextVideoRequested?.();
        }
    }, [isEpg, videoTime, duration, closing, speed, onNextVideoRequested]);

    const nextTitle = nextVideo ? isEpg ? nextVideo.title : getEpisodeName(nextVideo, t) : null;
    const videoName = React.useMemo(() => {
        const title = nextTitle || metaItem?.name;

        return !isEpg &&
            nextVideo !== null &&
            typeof nextVideo.season === 'number' &&
            typeof nextVideo.episode === 'number' ?
            `${asName(title)} (${formatEpisode(nextVideo, t)})`
            :
            title;
    }, [isEpg, metaItem, nextVideo, nextTitle, t]);

    const onDismissButtonClick = React.useCallback(() => {
        if (typeof onDismiss === 'function') {
            onDismiss();
        }
    }, [onDismiss]);

    const onWatchNowButtonClick = React.useCallback(() => {
        if (isEpg) {
            return;
        }

        requestedRef.current = true;
        if (typeof onNextVideoRequested === 'function') {
            onNextVideoRequested();
        }
    }, [isEpg, onNextVideoRequested]);

    React.useLayoutEffect(() => {
        (isEpg ? dismissButtonRef : watchNowButtonRef).current?.focus({ preventScroll: true });
    }, [isEpg]);

    return (
        <div className={classnames(className, styles['next'])} data-closes-first={''}>
            <svg className={styles['cassette']} viewBox={'0 0 126 90'} aria-hidden={'true'}>
                <defs>
                    <linearGradient id={'next-face'} x1={'0'} y1={'0'} x2={'0'} y2={'1'}>
                        <stop offset={'0'} stopColor={'var(--foreground-color-primary)'} />
                        <stop offset={'1'} stopColor={'var(--cream-bottom)'} />
                    </linearGradient>
                </defs>
                {Array.from({ length: 8 }, (_, i) => (
                    <rect key={i} x={7.4 - i * 0.8} y={9 - i} width={116} height={78} rx={13} fill={i < 2 ? 'var(--signal-deep)' : 'var(--signal)'} />
                ))}
                <rect x={1} y={1} width={116} height={78} rx={13} fill={'url(#next-face)'} />
                <g fill={'var(--background-color-primary)'}>
                    <rect x={28} y={9} width={62} height={4.6} rx={2.3} opacity={0.9} />
                    <rect x={43} y={64} width={11} height={5} rx={2.5} />
                    <rect x={64} y={64} width={11} height={5} rx={2.5} />
                    <circle cx={35} cy={38} r={16.5} />
                    <circle cx={83} cy={38} r={16.5} />
                </g>
                <circle cx={40} cy={38} r={5.5} fill={'var(--foreground-color-primary)'} />
                {isEpg ? <circle cx={88} cy={38} r={5.5} fill={'var(--foreground-color-primary)'} /> :
                    <text x={83} y={45.24} textAnchor={'middle'}>{count.left}</text>}
            </svg>
            <div className={styles['info']}>
                <small>{t(isEpg ? 'PLAYER_NEXT_VIDEO_TITLE_SHORT' : 'FILM_NEXT')}</small>
                <h3 dir={'auto'} title={videoName}>{nextTitle || videoName}</h3>
                <div className={styles['actions']}>
                    {!isEpg && (
                        <Button ref={watchNowButtonRef} className={styles['play']} onClick={onWatchNowButtonClick}
                            aria-label={t('PLAYER_NEXT_VIDEO_BUTTON_WATCH_COUNTDOWN', { seconds: count.left ?? 0 })}>
                            <Icon name={'play'} />
                            {t('FILM_PLAY_NOW')}
                        </Button>
                    )}
                    <Button ref={dismissButtonRef} className={styles['dismiss']} onClick={onDismissButtonClick}>
                        {t('FILM_NOT_NOW')}
                    </Button>
                </div>
            </div>
            {!isEpg && <div className={styles['remaining']}><div style={{ transform: 'scaleX(' + (count.left ?? 0) / count.all + ')' }} /></div>}
        </div>
    );
};

NextVideoPopup.propTypes = {
    className: PropTypes.string,
    metaItem: PropTypes.object,
    nextVideo: PropTypes.object,
    isEpg: PropTypes.bool,
    clock: PropTypes.object,
    duration: PropTypes.number,
    playbackSpeed: PropTypes.number,
    closing: PropTypes.shape({ from: PropTypes.number, seconds: PropTypes.number }),
    onDismiss: PropTypes.func,
    onNextVideoRequested: PropTypes.func
};

module.exports = NextVideoPopup;
