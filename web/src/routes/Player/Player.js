// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useLocation, useParams, useNavigate } = require('react-router');
const { useSearchParams } = require('react-router-dom');
const classnames = require('classnames');
const debounce = require('lodash.debounce');
const { useTranslation } = require('react-i18next');
const { default: useRouteFocused } = require('stremio/common/useRouteFocused');
const { useCore } = require('stremio/core');
const { useServices, useGamepad } = require('stremio/services');
const { useContentGamepadNavigation, useHorizontalNavGamepadNavigation } = require('stremio/services/GamepadNavigation');
const { useSettings, useProfile, useFullscreen, useToast, useStreamingServer, withCoreSuspender, usePlatform, useShortcut, getKeyboardShortcutKey, getKeyboardShortcutKeys, useDiscord, EMPTY_DISCORD_TIMESTAMPS, getPlaybackDiscordActivity } = require('stremio/common');
const { EPG_PLAYER_NOW_REFRESH_INTERVAL, getEpgTimeRange, useLiveRefresh } = require('stremio/common/EPG');
const { default: toPath } = require('stremio-router/toPath');
const { useGoBack, useReturnTo } = require('stremio-router');
const { Button } = require('stremio/components');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { default: PlayerClock } = require('./PlayerClock');
const usePWA = require('stremio/common/usePWA');
const { default: Drawer } = require('./Drawer');
const { default: usePlacing } = require('./usePlacing');
const { default: usePlayerMenus } = require('./usePlayerMenus');
const { default: usePanelLeaving } = require('./usePanelLeaving');
const { isTimeForNext } = require('./nextFilm');
const { default: Buffering } = require('./Buffering');
const VolumeChangeIndicator = require('./VolumeChangeIndicator');
const Error = require('./Error');
const ControlBar = require('./ControlBar');
const NextVideoPopup = require('./NextVideoPopup');
const StatisticsMenu = require('./StatisticsMenu');
const OptionsMenu = require('./OptionsMenu');
const { default: CastDevicesMenu } = require('./CastDevicesMenu');
const SubtitlesMenu = require('./SubtitlesMenu');
const { default: LiveSyncSubtitlesModal } = require('./SubtitlesMenu/LiveSync/LiveSync');
const { default: AudioMenu } = require('./AudioMenu');
const SpeedMenu = require('./SpeedMenu');
const { default: UpscalerMenu } = require('./UpscalerMenu');
const { default: CustomizeMenu } = require('./CustomizeMenu');
const { getClosing, isWorthAJump, partAt } = require('./parts');
const { default: useAutoSkip } = require('./useAutoSkip');
const { default: useParts } = require('./useParts');
const { default: useSkipPart } = require('./useSkipPart');
const { default: useSeekLoading } = require('./useSeekLoading');
const { default: useSeekPreview } = require('./useSeekPreview');
const { default: useUpscaler } = require('./useUpscaler');
const { default: useFileSize } = require('./useFileSize');
const { default: useNewLink } = require('./useNewLink');
const { forgetBroken, markBroken } = require('../Details/Streams/brokenSources');
const { getStart, keepPicked, rememberOpened, rememberStart } = require('../Details/Streams/openedSource');
const { hasEpisodes } = require('../Details/Streams/rightEpisode');
const { getOddMinutes, readFilm } = require('../Details/Streams/rightFilm');
const { default: useNextFilm } = require('./useNextFilm');
const { default: useNextSource } = require('./useNextSource');
const { isTimeToChoose } = require('./nextEpisode');
const { default: useTraktReport } = require('./useTraktReport');
const { default: useWatchSession } = require('./useWatchSession');
const { default: useShellTransport } = require('./useShellTransport');
const { default: useSourceRecovery } = require('./useSourceRecovery');
const { default: useNoSound } = require('./useNoSound');
const { default: useSilentSource } = require('./useSilentSource');
const { default: useSilentSwitch } = require('./useSilentSwitch');
const { default: getPreviousVideo } = require('./getPreviousVideo');
const { default: LoadingPicture } = require('./LoadingPicture');
const { default: SideDrawer } = require('./SideDrawer');
const { default: SideHandle } = require('./SideHandle');
const usePlayer = require('./usePlayer');
const { default: usePlayerHeading } = require('./usePlayerHeading');
const { default: usePlayerLandscapeLock } = require('./usePlayerLandscapeLock');
const { default: usePlayerTools } = require('./usePlayerTools');
const { default: usePlayOnDevice } = require('./usePlayOnDevice');
const { default: useCastDevice } = require('./useCastDevice');
const { default: useKeyboardSeek } = require('./useKeyboardSeek');
const { default: usePlaybackSpeedHold } = require('./usePlaybackSpeedHold');
const { stepSpeed } = require('./playbackSpeed');
const { default: createVolumeWheel } = require('./volumeWheel');
const { default: useStatistics } = require('./useStatistics');
const useVideo = require('./useVideo');
const { default: useAudio } = require('./useAudio');
const { default: useSubtitles, EXTERNAL_SUBTITLE_LOAD_ERROR } = require('./useSubtitles');
const { default: useSubtitlesFont } = require('./useSubtitlesFont');
const styles = require('./styles');
const Video = require('./Video');
const videoStyles = require('./Video/styles');
const { default: PictureInPictureWindow } = require('./PictureInPictureWindow');
const { default: usePictureInPicture } = require('./usePictureInPicture');
const { default: Indicator } = require('./Indicator/Indicator');
const { SkipPart } = require('./SkipPart');
const { default: ResumeNote, LengthNote } = require('./ResumeNote');
const { default: SyncNote } = require('./SyncNote');
const { JumpNote, Paused } = require('./Moments');
const { default: SourceNote, DoubtNote } = require('./SourceNote');
const { default: useMediaSession } = require('./useMediaSession');
const { getKnownArt } = require('stremio/common/filmNames');
const { formatEpisode, joinEpisodeParts } = require('stremio/common/format');
const { default: prepareFilm } = require('stremio/common/prepareFilm');
const { default: useEpisodeTitles } = require('stremio/common/Films/episodeTitles');
const { GLANCE, usePlaces } = require('stremio/common/WatchProgress');
const { toFilm, useKeptLinks } = require('stremio/common/Downloads');
const getVolumeLimit = require('stremio/common/getVolumeLimit');

const GAMEPAD_HANDLER_ID = 'player';

const CAST_DEVICES_REFRESH_INTERVAL = 5000;
const TORRENT_METADATA_TIMEOUT_MS = 5000;
// A stick that is let go says so. One whose gamepad went off does not, and even the slowest moves come closer together than this.
const STICK_RELEASE = 2500;

const Player = () => {
    const { stream, streamTransportUrl, metaTransportUrl, type, id, videoId } = useParams();
    const urlParams = React.useMemo(() => ({
        stream,
        streamTransportUrl,
        metaTransportUrl,
        type,
        id,
        videoId
    }), [stream, streamTransportUrl, metaTransportUrl, type, id, videoId]);
    const [queryParams] = useSearchParams();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const goBack = useGoBack();
    const returnTo = useReturnTo();
    const { t } = useTranslation();
    const services = useServices();
    const core = useCore();
    const gamepad = useGamepad();
    const forceTranscoding = React.useMemo(() => {
        return queryParams.has('forceTranscoding');
    }, [queryParams]);
    const profile = useProfile();
    usePlayerLandscapeLock(profile.settings.playerLandscapeLock);
    const [player, videoParamsChanged, streamStateChanged, timeChanged, seek, pausedChanged, ended, nextVideo] = usePlayer(urlParams);
    const [settings] = useSettings();
    const streamingServer = useStreamingServer();
    const isTorrent = typeof player.selected?.stream.infoHash === 'string' ||
        player.selected?.stream.url?.startsWith('magnet:') === true;
    const streamingServerOffline = streamingServer.settings?.type === 'Err';
    const video = useVideo();
    const platform = usePlatform();
    const { videoLoading, seeking: shellSeeking, lastSeekEnd } = useSeekLoading(platform.shell, video.state);
    const loadingStatisticsEnabled = settings.playerLoadingStatistics === true;
    const statistics = useStatistics(player, streamingServer, loadingStatisticsEnabled && videoLoading ? 1000 : 5000);
    const shellTransport = useShellTransport(platform.shell);
    const toast = useToast();
    const discord = useDiscord();
    const discordTimestamps = React.useRef(EMPTY_DISCORD_TIMESTAMPS);

    const [seeking, setSeeking] = React.useState(false);

    const [casting, setCasting] = React.useState(() => {
        return services.chromecast.active && services.chromecast.transport.getCastState() === cast.framework.CastState.CONNECTED;
    });
    const playbackDevices = React.useMemo(() => streamingServer.playbackDevices !== null && streamingServer.playbackDevices.type === 'Ready' ? streamingServer.playbackDevices.content : [], [streamingServer]);

    const playerRef = React.useRef(null);
    const bufferingRef = React.useRef();
    const errorRef = React.useRef();

    const [immersed, setImmersed] = React.useState(true);
    const [awaitsPicture, setAwaitsPicture] = React.useState(false);
    const setImmersedDebounced = React.useCallback(debounce(setImmersed, 3000), []);
    const barPressed = React.useRef(false);
    const [isIOSPWA] = usePWA();
    const [fullscreen, , , toggleFullscreen, fullscreenSupported, setVideoElement] = useFullscreen();
    React.useEffect(() => {
        const el = video.containerRef.current?.querySelector('video');
        setVideoElement(el || null);
        return () => setVideoElement(null);
    }, [video.state.manifest]);

    const {
        activeMenu, closeMenus, closeSubtitlesMenu, closeAudioMenu, closeSpeedMenu, closeUpscalerMenu,
        closeStatisticsMenu, closeCastDevicesMenu, toggleAudioMenu, toggleSideDrawer, toggleSpeedMenu,
        toggleSubtitlesMenu, toggleUpscalerMenu, toggleStatisticsMenu, toggleOptionsMenu, toggleCastDevicesMenu,
        openLiveSyncMenu, openStatisticsMenu, openCustomizeMenu, openOptionsMenu,
    } = usePlayerMenus();
    const castDevicesMenuOpen = activeMenu === 'castDevices';
    // The page with all the sources of this video.
    const sourcesPath = type && id && videoId ? `/detail/${[type, id, videoId].map(encodeURIComponent).join('/')}` : null;
    const metaItemContent = player.metaItem !== null && player.metaItem.type === 'Ready' ? player.metaItem.content : null;
    const film = React.useMemo(() => readFilm(metaItemContent), [metaItemContent]);
    const heading = usePlayerHeading(player);
    const upscaler = useUpscaler(metaItemContent, video.state.stream);
    const { episodes: titledEpisodes, isWaiting: titlesWaiting } = useEpisodeTitles(metaItemContent, profile.settings.interfaceLanguage);
    const parts = useParts({ show: id, videoId, seriesInfo: player.seriesInfo }, video.state);
    const closing = React.useMemo(() => getClosing(parts, video.state.duration), [parts, video.state.duration]);

    const keptLinks = useKeptLinks(id);

    const isEpg = (player.live ?? null) !== null;
    const currentEpgVideo = player.live?.currentProgram ?? null;
    const upcomingVideo = isEpg ? player.live?.nextProgram ?? null : player.nextVideo;
    const previousVideo = React.useMemo(() => {
        return isEpg || metaItemContent === null ? null : getPreviousVideo(metaItemContent.videos, player.selected?.streamRequest?.path.id);
    }, [isEpg, metaItemContent, player.selected]);
    const epgNow = useLiveRefresh('Player', 'player', isEpg, EPG_PLAYER_NOW_REFRESH_INTERVAL);
    const livePlayback = isEpg || video.state.live !== null;
    const seekStart = livePlayback ? video.state.live?.start : 0;
    const seekEnd = livePlayback ? video.state.live?.end : video.state.duration;
    const clock = video.clock;
    const hasTime = React.useSyncExternalStore(clock.subscribeTime, () => Number.isFinite(clock.time()));
    const canSeek = Number.isFinite(seekStart) && Number.isFinite(seekEnd) && seekEnd > seekStart && hasTime;
    const seekPreview = useSeekPreview(video.state.stream, video.state.duration, canSeek && !livePlayback, {
        loaded: video.state.loaded === true,
        blocked: videoLoading || shellSeeking,
        lastSeekEnd,
    });
    const [nextVideoPopupDismissal, setNextVideoPopupDismissal] = React.useState(null);
    const nextVideoPopupDismissed = nextVideoPopupDismissal !== null && nextVideoPopupDismissal.stream === video.state.stream &&
        (!isEpg || nextVideoPopupDismissal.programId === currentEpgVideo?.id);
    const fileSize = useFileSize(platform.shell, video.state.stream);
    const watchSession = useWatchSession({
        clock,
        player,
        videoId,
        videoState: video.state,
        fileSize,
        live: isEpg || type === 'tv',
        outro: closing?.from ?? null,
        seeking,
        timeChanged,
        seek,
        pausedChanged,
        nextVideo,
        videoParamsChanged,
    });
    useTraktReport({ clock, player, session: watchSession, videoState: video.state, live: isEpg || type === 'tv' });
    const { renewLink, askSources, choose, goOn } = useNewLink({
        session: watchSession,
        selected: player.selected,
        titleId: id,
        videoId,
        episodes: titledEpisodes,
        film,
        isTorrent,
        // Nobody goes on from a place in a channel.
        isLive: isEpg || type === 'tv',
    });
    const { error, attempt, retry, clearError, onSourceFailed } = useSourceRecovery(watchSession, renewLink);
    // A video that the person paused waits for them when it has to be loaded again, even with a new link. Another video
    // always plays.
    const currentVideo = videoId ?? watchSession;
    const loadedVideo = React.useRef(null);
    const pausedVideo = React.useRef(null);
    // The player knows nothing about the pause until the video is there again.
    const isPaused = video.state.paused ?? pausedVideo.current === currentVideo;
    const { isQuiet, isSilent } = useSilentSource({
        session: watchSession,
        attempt,
        // Nobody waits for a source while they paused it.
        isWaiting: videoLoading && !casting && !isPaused,
        isTorrent,
        clock,
        downloaded: statistics.downloaded,
    });
    useNoSound(platform.shell, !videoLoading && !casting && !isPaused);
    const hasNoOther = useSilentSwitch({
        session: watchSession,
        isQuiet,
        isSilent,
        canSwitch: error === null && !isPaused,
        askSources,
        choose,
        goOn,
    });
    const isSourceSilent = isSilent && hasNoOther;
    const problem = React.useMemo(() => {
        return error ?? (isSourceSilent ? { message: t('WATCH_SOURCE_SILENT') } : null);
    }, [error, isSourceSilent, t]);
    React.useEffect(() => {
        if (video.state.loaded && video.state.paused !== null) {
            pausedVideo.current = video.state.paused ? loadedVideo.current : null;
        }
    }, [video.state.loaded, video.state.paused]);
    const onRetry = React.useCallback(() => {
        pausedVideo.current = null;
        retry();
    }, [retry]);
    const [dismissedResumeNote, setDismissedResumeNote] = React.useState(null);
    const [dismissedLengthNote, setDismissedLengthNote] = React.useState(null);
    const played = React.useSyncExternalStore(clock.subscribeTime, () => watchSession.hasPlayed());
    // The play button of the title page leaves out a source that stopped, until it plays again.
    const playedStream = player.selected?.stream ?? null;
    React.useEffect(() => {
        if (!played || playedStream === null) return;
        forgetBroken(playedStream);
        if (videoId) keepPicked(videoId, playedStream);
    }, [played, playedStream, videoId]);
    React.useEffect(() => {
        if (videoId && playedStream !== null) rememberOpened(videoId, playedStream);
    }, [videoId, playedStream]);
    // The error stays for a moment after the person takes another source, and says nothing about that one.
    const markedError = React.useRef(null);
    React.useEffect(() => {
        if (error === markedError.current) return;
        markedError.current = error;
        const isOurs = !navigator.onLine || isTorrent && streamingServerOffline;
        if (error !== null && playedStream !== null && !isOurs) markBroken(playedStream);
    }, [error, playedStream, isTorrent, streamingServerOffline]);
    const resumeNoteOpen = watchSession.startTime >= GLANCE && played && dismissedResumeNote !== watchSession;
    const onDismissResumeNote = React.useCallback(() => setDismissedResumeNote(watchSession), [watchSession]);
    // The minute that they had with a source that can be another episode, as long as this one is long enough for it.
    const { offeredTime } = watchSession;
    // What is wrong with this source, when nobody has a better one.
    const doubt = getStart(videoId, `#${pathname}`)?.note ?? null;
    const offerOpen = offeredTime > 0 && offeredTime < (video.state.duration ?? 0) && played && dismissedResumeNote !== watchSession;
    const liveEpgRange = currentEpgVideo === null ? null : getEpgTimeRange(currentEpgVideo);
    // A clock event should only wake the page on entry to or exit from a timed state.
    const nextVideoPopupOpen = React.useSyncExternalStore(clock.subscribeTime, () => {
        if (!upcomingVideo || nextVideoPopupDismissed || !settings.bingeWatching || settings.nextVideoNotificationDuration <= 0) return false;
        const time = clock.time();
        const remaining = isEpg ?
            liveEpgRange === null ? null : liveEpgRange.endTime - epgNow
            :
            time === null || video.state.duration === null ? null : video.state.duration - time;
        return (closing !== null && time !== null && time >= closing.from) ||
            (remaining !== null && remaining > 0 && remaining <= settings.nextVideoNotificationDuration);
    });
    const prepareNext = React.useSyncExternalStore(clock.subscribeTime, () => isTimeForNext(video.state, nextVideoPopupOpen));
    // An episode on this computer needs no source.
    const nextFromAddons = !isEpg && hasEpisodes(type) && player.nextVideo !== null && keptLinks[player.nextVideo.id] === undefined ? player.nextVideo : null;
    const chooseNow = React.useSyncExternalStore(clock.subscribeTime, () => watchSession.hasPlayed() &&
        isTimeToChoose({ time: clock.time(), duration: video.state.duration }));
    const isNextStarted = usePlaces(urlParams.id)[nextFromAddons?.id]?.time > 0;
    const nextSource = useNextSource({
        nextVideo: nextFromAddons,
        episodes: titledEpisodes,
        isWaiting: titlesWaiting,
        selected: player.selected,
        address: urlParams,
        isTime: chooseNow,
        isStarted: isNextStarted,
    });
    useNextFilm({
        nextVideo: platform.shell.active && settings.bingeWatching ? nextFromAddons : null,
        link: nextSource?.link ?? null,
        isTime: played && prepareNext && !nextVideoPopupDismissed,
        serverUrl: streamingServer.baseUrl ? streamingServer.selected.transportUrl : null,
        prepare: (address) => prepareFilm(platform.shell, address),
    });

    const castDevices = React.useMemo(() => {
        return playbackDevices
            .filter(({ type }) => type === 'chromecast' || type === 'tv')
            .sort((a, b) => a.type === b.type ? 0 : a.type === 'chromecast' ? -1 : 1);
    }, [playbackDevices]);
    const [castDevicesSearching, setCastDevicesSearching] = React.useState(false);
    const castDevicesLoading = platform.shell.active && (castDevicesSearching || (streamingServer.playbackDevices !== null && streamingServer.playbackDevices.type === 'Loading'));
    const { streamingUrl: castStreamingUrl } = usePlayOnDevice(player.selected?.stream ?? null);
    const shellCastSupported = platform.shell.active && castStreamingUrl !== null;
    const refreshCastDevices = React.useCallback(() => {
        if (platform.shell.active) {
            core.transport.dispatch({
                action: 'StreamingServer',
                args: {
                    action: 'RefreshPlaybackDevices',
                }
            });
        }
    }, [platform.shell.active]);
    React.useEffect(() => {
        if (castDevicesMenuOpen && platform.shell.active) {
            setCastDevicesSearching(true);
            refreshCastDevices();
            const interval = setInterval(refreshCastDevices, CAST_DEVICES_REFRESH_INTERVAL);
            const timeout = setTimeout(() => setCastDevicesSearching(false), CAST_DEVICES_REFRESH_INTERVAL);
            return () => {
                clearInterval(interval);
                clearTimeout(timeout);
                setCastDevicesSearching(false);
            };
        }
    }, [castDevicesMenuOpen, refreshCastDevices]);

    const pip = usePictureInPicture({ video, shell: platform.shell, error, onWindowOpened: closeMenus });
    // It starts the next episode by itself, so it is only there while it can be seen.
    const nextVideoPopupShown = nextVideoPopupOpen && pip.window === null && problem === null;
    const menuOpen = activeMenu !== null;
    // The card of the next episode is small and the film goes on under it, so the keys that play the film still work.
    // Only the arrows to the sides are for the card: they go from one of its buttons to the other.
    const menusOpen = menuOpen || nextVideoPopupShown;
    const subtitlesFontFamily = useSubtitlesFont(settings.subtitlesFont, pip.window);
    const routeFocused = useRouteFocused() || pip.focused;

    const onAudioTrackSelected = useAudio({
        player,
        video,
        settings,
        streamStateChanged,
    });

    const {
        streamSubtitles,
        allSubtitleTracks,
        extraSubtitleTracks,
        selectedExtraSubtitleTrackId,
        syncNote,
        subtitlesMenuProps,
        liveSyncMenuProps,
        subtitlesLoading,
        subtitlesDelay,
        delayMoves,
    } = useSubtitles({
        player,
        video,
        settings,
        hasPremium: profile.hasPremium,
        streamStateChanged,
        menusOpen: menuOpen,
        routeFocused,
        closeMenus,
        closeSubtitlesMenu,
        toggleSubtitlesMenu,
        openLiveSyncMenu,
    });
    // Whoever goes on with a film has seen what it is.
    const isNewFilm = played && doubt === null && watchSession.startTime < GLANCE && offeredTime === 0 && dismissedLengthNote !== watchSession;
    const isStrangeVideo = syncNote?.isStrangeVideo === true;
    const oddMinutes = React.useMemo(() => isNewFilm ? getOddMinutes(playedStream, film, video.state.duration, isStrangeVideo) : null, [isNewFilm, playedStream, film, video.state.duration, isStrangeVideo]);
    const onDismissLengthNote = React.useCallback(() => setDismissedLengthNote(watchSession), [watchSession]);

    const playingOnExternalDevice = React.useRef(false);
    const { castToDevice, stopBeforeLocalPlay, isCasting } = useCastDevice(castStreamingUrl, streamingServer.casting, video, subtitlesDelay, playingOnExternalDevice);
    const onCastDeviceSelected = (deviceId) => {
        castToDevice(deviceId);
        closeCastDevicesMenu();
    };

    const VIDEO_SCALES = ['contain', 'cover', 'fill'];

    const {
        start: startPlaybackSpeedHold,
        finish: finishPlaybackSpeedHold,
        cancel: cancelPlaybackSpeedHold,
        isActive: isPlaybackSpeedHoldActive,
        consumeClick: consumePlaybackSpeedHoldClick,
    } = usePlaybackSpeedHold(routeFocused && !menuOpen, video.state.stream, video.state.playbackSpeed, video.setPlaybackSpeed);
    const detailsHold = React.useRef(null);
    const controlBarRef = React.useRef(null);

    const HOLD_DELAY = 400;

    // Plays another episode here, and goes on watching without a stop on its page.
    const openVideo = React.useCallback((episode) => {
        // An episode on this computer needs no other link. The next one has its source chosen already. Without one, the page of
        // the episode plays a new link of the saved release, or the best source, and leaves only a link to another app for the
        // person to press.
        const streamsHref = typeof episode.deepLinks.metaDetailsStreams === 'string' ? `${episode.deepLinks.metaDetailsStreams}?play=1` : null;
        // The core has a link for the next one too, but nobody looked whether it is the right episode.
        const link = episode.id === nextFromAddons?.id ? nextSource?.link ?? streamsHref : null;
        const playerHref = keptLinks[episode.id] ?? link ?? episode.deepLinks.player ?? streamsHref;
        const isFound = nextSource !== null && playerHref === nextSource.link;
        rememberStart(episode.id, isFound ? { isChecked: nextSource.isChecked, leaves: null, offersPlace: false, note: null } : null);
        if (playerHref) {
            navigate(toPath(playerHref), { replace: true });
        }
    }, [navigate, keptLinks, nextFromAddons, nextSource]);

    const onEnded = React.useCallback(() => {
        if (isEpg) {
            ended();
            return;
        }

        if (!watchSession.goOn(true)) {
            onSourceFailed({ message: t(watchSession.hasPlayed() ? 'WATCH_SOURCE_STOPPED' : 'WATCH_SOURCE_NOT_READY') });
            return;
        }

        ended();
        // Who said "Not now" to the next episode does not get it at the end either.
        if (player.nextVideo !== null && settings.bingeWatching && !nextVideoPopupDismissed) {
            openVideo(player.nextVideo);
        } else {
            goBack();
        }
    }, [isEpg, player.nextVideo, settings.bingeWatching, nextVideoPopupDismissed, watchSession, onSourceFailed, openVideo, ended, goBack, t]);

    const onError = React.useCallback((error) => {
        // Nothing else of it is written down: an address of a film or a subtitle can hold a key of the viewer.
        console.error('Player', error.code, error.message);
        if (error.critical) {
            onSourceFailed(watchSession.hasPlayed() ? { message: t('WATCH_SOURCE_STOPPED') } : error);
        } else if (error.code !== EXTERNAL_SUBTITLE_LOAD_ERROR) { // Another subtitle can take its place, so useSubtitles tells it.
            toast.show({
                type: 'error',
                title: t('ERROR'),
                message: t('PLAYER_VIDEO_ERROR_' + error.code, { defaultValue: t('GENERIC_ERROR_MESSAGE') }),
                timeout: 3000
            });
        }
    }, [watchSession, onSourceFailed, t, toast]);

    const onPlayRequested = React.useCallback(() => {
        setSeeking(false);
        if (stopBeforeLocalPlay()) return;
        playingOnExternalDevice.current = false;
        video.setPaused(false);
    }, []);

    const onPlayRequestedDebounced = React.useCallback(debounce(onPlayRequested, 200), []);

    const onPauseRequested = React.useCallback(() => {
        video.setPaused(true);
    }, []);

    const onPauseRequestedDebounced = React.useCallback(debounce(onPauseRequested, 200), []);
    const onMuteRequested = React.useCallback(() => {
        video.setMuted(true);
    }, []);

    const onUnmuteRequested = React.useCallback(() => {
        video.setMuted(false);
    }, []);

    const onVolumeChangeRequested = React.useCallback((volume) => {
        video.setVolume(volume);
    }, []);

    const commitSeek = React.useCallback((time) => {
        if (!canSeek) {
            return;
        }
        const target = Math.max(seekStart, Math.min(seekEnd, time));
        video.setTime(target);
        watchSession.seek(target, video.state.duration);
    }, [canSeek, seekStart, seekEnd, video.state.duration, watchSession]);
    const {
        time: keyboardSeekTime,
        seekBy: seekByKeyboard,
        seekTo: onSeekRequested,
        cancel: cancelKeyboardSeek,
        flush: flushKeyboardSeek,
        release: releaseKeyboardSeek,
    } = useKeyboardSeek({
        getTime: clock.time,
        duration: seekEnd,
        minimum: seekStart,
        onSeek: commitSeek,
        setSeeking,
    });
    const [jump, setJump] = React.useState(null);
    const volumeWheel = React.useRef(null);
    volumeWheel.current ??= createVolumeWheel();
    const onKeyboardSeekRequested = React.useCallback((offset) => {
        if (!canSeek) {
            return;
        }
        setImmersedDebounced.cancel();
        setImmersed(false);
        setJump({ offset });
        seekByKeyboard(offset);
    }, [canSeek, seekByKeyboard]);
    const overlayHidden = React.useMemo(() => {
        return keyboardSeekTime === null && immersed && !awaitsPicture && !casting && video.state.paused !== null && !video.state.paused && activeMenu === null && !videoLoading && problem === null;
    }, [keyboardSeekTime, immersed, awaitsPicture, casting, video.state.paused, activeMenu, videoLoading, problem]);

    const onSeekByRequested = React.useCallback((offset) => {
        onKeyboardSeekRequested(offset);
        releaseKeyboardSeek();
        setImmersedDebounced(true);
    }, [onKeyboardSeekRequested, releaseKeyboardSeek, setImmersedDebounced]);
    // Nothing can be controlled before the video starts, so the bar waits until the mouse moves.
    const controlsWaiting = !video.state.loaded && immersed && !casting && !menusOpen && problem === null;

    const placingSubtitles = usePlacing(video.state.extraSubtitlesOffset ?? video.state.subtitlesOffset ?? null, activeMenu === 'subtitles');

    React.useEffect(() => {
        if (!video.state.manifest?.props.includes('subtitlesOffsetMinimum')) {
            return;
        }

        const videoContainerElement = video.containerRef.current;
        const controlBarElement = controlBarRef.current;
        if (!videoContainerElement || !controlBarElement) {
            return;
        }

        const updateSubtitlesOffsetMinimum = () => {
            const videoHeight = videoContainerElement.getBoundingClientRect().height;
            const rem = parseFloat(getComputedStyle(controlBarElement).fontSize);
            // Only the bar lifts them. Without it they stand where the person put them.
            const controlBarHeight = pip.window || overlayHidden || controlsWaiting || placingSubtitles ? 0 :
                Math.max(14.8 * rem, controlBarElement.getBoundingClientRect().height);
            const offsetMinimum = videoHeight > 0 ? Math.ceil(controlBarHeight / videoHeight * 100) : 0;
            video.setSubtitlesOffsetMinimum(offsetMinimum);
        };

        updateSubtitlesOffsetMinimum();

        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', updateSubtitlesOffsetMinimum);
            return () => window.removeEventListener('resize', updateSubtitlesOffsetMinimum);
        }

        const resizeObserver = new ResizeObserver(updateSubtitlesOffsetMinimum);
        resizeObserver.observe(videoContainerElement);
        resizeObserver.observe(controlBarElement);
        return () => resizeObserver.disconnect();
    }, [overlayHidden, controlsWaiting, placingSubtitles, pip.window, video.state.manifest, video.setSubtitlesOffsetMinimum]);

    const onPlaybackSpeedChanged = React.useCallback((speed) => {
        video.setPlaybackSpeed(speed);
        streamStateChanged({ playbackSpeed: speed });
    }, [video.setPlaybackSpeed, streamStateChanged]);

    const onVideoScaleChanged = React.useCallback(() => {
        const currentScale = video.state.videoScale || 'contain';
        const currentIndex = VIDEO_SCALES.indexOf(currentScale);
        const nextScale = VIDEO_SCALES[(currentIndex + 1) % VIDEO_SCALES.length];
        video.setVideoScale(nextScale);
        streamStateChanged({ videoScale: nextScale });
    }, [video.state.videoScale, video.setVideoScale, streamStateChanged]);

    const onDismissNextVideoPopup = React.useCallback(() => {
        setNextVideoPopupDismissal({ stream: video.state.stream, programId: currentEpgVideo?.id });
    }, [video.state.stream, currentEpgVideo?.id]);

    const onNextVideoRequested = React.useCallback(() => {
        if (isEpg) {
            return;
        }

        if (player.nextVideo !== null) {
            cancelKeyboardSeek();
            watchSession.goOn(false);
            openVideo(player.nextVideo);
        }
    }, [player.nextVideo, isEpg, watchSession, openVideo, cancelKeyboardSeek]);

    const onStartOverRequested = React.useCallback(() => {
        onSeekRequested(0);
        onDismissResumeNote();
    }, [onSeekRequested, onDismissResumeNote]);

    const onOfferTaken = React.useCallback(() => {
        onSeekRequested(offeredTime);
        onDismissResumeNote();
    }, [onSeekRequested, offeredTime, onDismissResumeNote]);

    const onPreviousVideoRequested = React.useCallback(() => {
        if (previousVideo !== null) {
            cancelKeyboardSeek();
            openVideo(previousVideo);
        }
    }, [previousVideo, openVideo, cancelKeyboardSeek]);

    const onVideoClick = React.useCallback(() => {
        if (video.state.paused !== null && !consumePlaybackSpeedHoldClick()) {
            if (video.state.paused) {
                onPlayRequestedDebounced();
            } else {
                onPauseRequestedDebounced();
            }
        }
    }, [video.state.paused, consumePlaybackSpeedHoldClick, onPlayRequestedDebounced, onPauseRequestedDebounced]);

    const onVideoDoubleClick = React.useCallback(() => {
        onPlayRequestedDebounced.cancel();
        onPauseRequestedDebounced.cancel();
        toggleFullscreen();
    }, [toggleFullscreen]);

    const onContainerMouseDown = React.useCallback((event) => {
        if (activeMenu && !event.nativeEvent[`${activeMenu}MenuClosePrevented`]) closeMenus();
    }, [activeMenu, closeMenus]);

    const onContainerMouseMove = React.useCallback(() => {
        setImmersed(false);
        if (!barPressed.current) {
            setImmersedDebounced(true);
        }
    }, []);

    // Whoever rests on the bar waits for the picture there, so the bar stays until it came and was seen.
    const onPictureAwaited = React.useCallback((awaited, came) => {
        setAwaitsPicture(awaited);
        if (came) onContainerMouseMove();
    }, [onContainerMouseMove]);

    const onContainerMouseLeave = React.useCallback(() => {
        setImmersedDebounced.cancel();
        setImmersed(true);
    }, []);

    const onBarMouseDown = React.useCallback((event) => {
        if (event.button !== 0) return;

        barPressed.current = true;
        setImmersedDebounced.cancel();
        setImmersed(false);
    }, []);

    const onPlayPause = React.useCallback(() => {
        if (!menuOpen && video.state.paused !== null) {
            if (video.state.paused) {
                onPlayRequested();
                setSeeking(false);
            } else {
                onPauseRequested();
            }
        }
    }, [menuOpen, video.state.paused]);

    const stickSide = React.useRef(0);
    // A stick that is held sends one move after another. They add up, and the film goes there once, when it is let go.
    const releaseStickSeek = React.useCallback(debounce(() => {
        stickSide.current = 0;
        releaseKeyboardSeek();
        setImmersedDebounced(true);
    }, STICK_RELEASE), []);
    React.useEffect(() => () => releaseStickSeek.cancel(), []);
    const onStickSeek = React.useCallback((offset) => {
        if (menuOpen) return;
        // Turned the other way without a rest between, it starts anew from where it came to.
        if (stickSide.current === -Math.sign(offset)) releaseKeyboardSeek();
        stickSide.current = Math.sign(offset);
        onKeyboardSeekRequested(offset);
        releaseStickSeek();
    }, [menuOpen, onKeyboardSeekRequested, releaseStickSeek]);

    const onVolumeUp = React.useCallback(() => {
        if (!menuOpen && video.state.volume !== null) {
            onVolumeChangeRequested(Math.min(video.state.volume + 5, 200));
        }
    }, [menuOpen, video.state.volume]);

    const onVolumeDown = React.useCallback(() => {
        if (!menuOpen && video.state.volume !== null) {
            onVolumeChangeRequested(Math.max(video.state.volume - 5, 0));
        }
    }, [menuOpen, video.state.volume]);

    const onGamepadSeekAndVol = React.useCallback((axis) => {
        switch(axis) {
            case 'left': {
                onStickSeek(-settings.seekTimeDuration);
                break;
            }
            case 'right': {
                onStickSeek(settings.seekTimeDuration);
                break;
            }
            case 'up': {
                onVolumeUp();
                break;
            }
            case 'down': {
                onVolumeDown();
                break;
            }
        }
    }, [onStickSeek, settings.seekTimeDuration, onVolumeUp, onVolumeDown]);

    useContentGamepadNavigation(playerRef, GAMEPAD_HANDLER_ID);

    React.useEffect(() => {
        gamepad?.on('buttonX', GAMEPAD_HANDLER_ID, onPlayPause);
        gamepad?.on('analogRight', GAMEPAD_HANDLER_ID, onGamepadSeekAndVol);
        gamepad?.on('analogRightRest', GAMEPAD_HANDLER_ID, releaseStickSeek.flush);

        return () => {
            gamepad?.off('buttonX', GAMEPAD_HANDLER_ID);
            gamepad?.off('analogRight', GAMEPAD_HANDLER_ID);
            gamepad?.off('analogRightRest', GAMEPAD_HANDLER_ID);
        };
    }, [onPlayPause, onGamepadSeekAndVol, releaseStickSeek]);

    const [torrentMetadataTimedOutFor, setTorrentMetadataTimedOutFor] = React.useState(null);
    const torrentMetadataTimedOut = torrentMetadataTimedOutFor === player.selected;
    const waitingForTorrentEpisode = !torrentMetadataTimedOut && player.metaItem?.type === 'Loading' &&
        !casting && streamingServer.baseUrl !== null &&
        player.selected?.streamRequest?.path?.type === 'series' &&
        typeof player.selected.stream.infoHash === 'string' &&
        (player.selected.stream.fileIdx === null || typeof player.selected.stream.fileIdx === 'undefined') &&
        !player.selected.stream.fileMustInclude?.length;

    React.useEffect(() => {
        if (!waitingForTorrentEpisode) return;
        const timeout = setTimeout(() => setTorrentMetadataTimedOutFor(player.selected), TORRENT_METADATA_TIMEOUT_MS);
        return () => clearTimeout(timeout);
    }, [player.selected, waitingForTorrentEpisode]);

    // Without a server its address stays empty, so only this tells that the wait for it is over. A film that already plays
    // without a server goes on while the server is asked again.
    const isServerAsked = streamingServer.settings?.type === 'Loading';
    const serverAnswer = React.useRef(null);
    if (!isServerAsked) serverAnswer.current = { film: player.selected, isThere: streamingServer.baseUrl !== null };
    const waitingForServer = isServerAsked && !(serverAnswer.current?.film === player.selected && !serverAnswer.current.isThere);
    React.useEffect(() => {
        clearError();
        cancelKeyboardSeek();
        video.unload();

        if (player.selected && player.stream?.type === 'Ready' && !waitingForServer && !waitingForTorrentEpisode) {
            loadedVideo.current = currentVideo;
            video.load({
                stream: {
                    ...player.stream.content,
                    subtitles: streamSubtitles
                },
                autoplay: casting || pausedVideo.current !== currentVideo,
                time: watchSession.getTime(),
                forceTranscoding: forceTranscoding || casting,
                maxAudioChannels: settings.surroundSound ? 32 : 2,
                audioPassthrough: platform.shell.capabilities.audioPassthrough ? settings.audioPassthrough : undefined,
                hardwareDecoding: settings.hardwareDecoding,
                assSubtitlesStyling: settings.assSubtitlesStyling,
                gpuVideoProcessing: settings.gpuVideoProcessing && platform.shell.capabilities.gpuVideoProcessing,
                videoMode: settings.videoMode,
                platform: platform.name,
                streamingServerURL: streamingServer.baseUrl ?
                    casting ?
                        streamingServer.baseUrl
                        :
                        streamingServer.selected.transportUrl
                    :
                    null,
                seriesInfo: torrentMetadataTimedOut ? null : player.seriesInfo,
                mediaTitle: heading.line,
            }, {
                chromecastTransport: services.chromecast.active ? services.chromecast.transport : null,
                shellTransport,
            });
        }
    }, [streamingServer.baseUrl, player.selected, player.stream, streamSubtitles, forceTranscoding, casting, cancelKeyboardSeek, waitingForServer, waitingForTorrentEpisode, attempt]);

    React.useEffect(() => {
        if (playingOnExternalDevice.current && video.state.paused === false) {
            onPauseRequested();
        } else if (video.state.paused !== null) {
            pausedChanged(video.state.paused);
        }
    }, [video.state.paused]);

    React.useEffect(() => {
        videoParamsChanged(video.state.videoParams);
    }, [video.state.videoParams]);

    const partToSkip = React.useSyncExternalStore(clock.subscribeTime, () => {
        const part = partAt(parts, clock.time());
        return !isEpg && isWorthAJump(part, clock.time()) ? part : null;
    });
    // Nothing of the story comes behind these credits, so a jump to the end would only leave the player.
    const isClosing = closing !== null && partToSkip !== null && partToSkip.from >= closing.from;
    const canSkip = partToSkip !== null && (!isClosing || player.nextVideo !== null && !nextVideoPopupDismissed);
    const isSkipCovered = nextVideoPopupOpen || menuOpen || pip.window !== null || problem !== null;
    const skipPart = useSkipPart(canSkip ? partToSkip.kind : null, !overlayHidden, isSkipCovered);
    const autoSkip = useAutoSkip(parts, clock, isEpg || isSkipCovered || offerOpen, onSeekRequested);
    const onSkipPart = React.useCallback(() => {
        if (autoSkip.skipped !== null) {
            autoSkip.goBack();
            return;
        }
        // The key works in all of the part, also when the button is gone.
        if (!canSkip || isSkipCovered) return;
        if (isClosing) onNextVideoRequested();
        else onSeekRequested(partToSkip.to);
    }, [autoSkip.skipped, autoSkip.goBack, canSkip, isSkipCovered, isClosing, partToSkip, onNextVideoRequested, onSeekRequested]);
    useShortcut('skipPart', onSkipPart);

    React.useEffect(() => {
        if (!isCasting()) playingOnExternalDevice.current = false;
    }, [video.state.stream, isCasting]);

    React.useEffect(() => {
        if (video.state.stream === null || !video.state.manifest?.props.includes('videoScale')) {
            return;
        }

        video.setVideoScale(player.streamState?.videoScale ?? 'contain');
    }, [player.streamState?.videoScale, video.state.manifest, video.state.stream, video.setVideoScale]);

    React.useEffect(() => {
        if (video.state.manifest?.props.includes('mediaTitle')) {
            video.setMediaTitle(heading.line);
        }
    }, [heading.line, video.state.manifest, video.setMediaTitle]);

    React.useEffect(() => {
        const speed = player.streamState?.playbackSpeed;
        if (video.state.stream === null || !video.state.manifest?.props.includes('playbackSpeed') || typeof speed !== 'number') {
            return;
        }

        video.setPlaybackSpeed(speed);
    }, [player.streamState?.playbackSpeed, video.state.manifest, video.state.stream, video.setPlaybackSpeed]);

    React.useEffect(() => {
        if (!Array.isArray(video.state.audioTracks) || video.state.audioTracks.length === 0) {
            closeAudioMenu();
        }
    }, [video.state.audioTracks]);

    React.useEffect(() => {
        if (video.state.playbackSpeed === null) {
            closeSpeedMenu();
        }
    }, [video.state.playbackSpeed]);

    React.useEffect(() => {
        if (video.state.stream === null) {
            closeUpscalerMenu();
        }
    }, [video.state.stream]);

    React.useEffect(() => {
        const toastFilter = (item) => item?.dataset?.type === 'CoreEvent';
        toast.addFilter(toastFilter);
        const onCastStateChange = () => {
            setCasting(services.chromecast.active && services.chromecast.transport.getCastState() === cast.framework.CastState.CONNECTED);
        };
        const onChromecastServiceStateChange = () => {
            onCastStateChange();
            if (services.chromecast.active) {
                services.chromecast.transport.on(
                    cast.framework.CastContextEventType.CAST_STATE_CHANGED,
                    onCastStateChange
                );
            }
        };
        const onCoreEvent = (name) => {
            if (name === 'PlayingOnDevice') {
                playingOnExternalDevice.current = true;
                onPauseRequested();
            }
        };
        services.chromecast.on('stateChanged', onChromecastServiceStateChange);
        core.on('event', onCoreEvent);
        onChromecastServiceStateChange();
        return () => {
            toast.removeFilter(toastFilter);
            services.chromecast.off('stateChanged', onChromecastServiceStateChange);
            core.off('event', onCoreEvent);
            if (services.chromecast.active) {
                services.chromecast.transport.off(
                    cast.framework.CastContextEventType.CAST_STATE_CHANGED,
                    onCastStateChange
                );
            }
        };
    }, []);

    React.useEffect(() => {
        // Nobody sees a closed window, so the video must not go on in it.
        const closed = platform.shell.state.windowClosed && !casting;
        if (closed || (settings.pauseOnMinimize && platform.shell.state.windowHidden)) {
            onPauseRequested();
        }
    }, [settings.pauseOnMinimize, platform.shell.state.windowClosed, platform.shell.state.windowHidden]);

    React.useEffect(() => {
        if (video.state.stream === null || !heading.line) {
            discordTimestamps.current = EMPTY_DISCORD_TIMESTAMPS;
            discord.setActivity(null);
            return;
        }

        const update = () => {
            const { activity, timestamps } = getPlaybackDiscordActivity({
                title: heading.line,
                image: metaItemContent?.poster || metaItemContent?.background || null,
                paused: video.state.paused,
                time: video.state.time,
                duration: video.state.duration,
                timestamps: discordTimestamps.current,
            });

            discordTimestamps.current = timestamps;
            discord.setActivity(activity);
        };
        update();
        return clock.subscribeTime(update);
    }, [discord.setActivity, heading.line, metaItemContent, video.state.duration, video.state.paused, video.state.stream, clock]);

    React.useEffect(() => {
        return () => {
            discord.setActivity(null);
        };
    }, [discord.setActivity]);

    useMediaSession(
        video.state,
        player,
        fullscreen,
        onPlayRequested,
        onPauseRequested,
        previousVideo !== null ? onPreviousVideoRequested : null,
        player.nextVideo !== null ? onNextVideoRequested : null,
    );

    React.useEffect(() => {
        const onMediaKey = (action) => {
            switch (action) {
                case 'play-pause':
                    if (video.state.paused !== null) {
                        video.state.paused ? onPlayRequested() : onPauseRequested();
                    }
                    break;
                case 'play':
                    onPlayRequested();
                    break;
                case 'pause':
                    onPauseRequested();
                    break;
                case 'previous-track':
                    onPreviousVideoRequested();
                    break;
                case 'next-track':
                    onNextVideoRequested();
                    break;
            }
        };
        platform.shell.on('media-key', onMediaKey);
        return () => platform.shell.off('media-key', onMediaKey);
    }, [video.state.paused, onPlayRequested, onPauseRequested, onPreviousVideoRequested, onNextVideoRequested]);

    useShortcut('seekForward', React.useCallback((combo) => {
        const seekDuration = combo === 1 ? settings.seekShortTimeDuration : settings.seekTimeDuration;
        onKeyboardSeekRequested(seekDuration);
    }, [settings.seekShortTimeDuration, settings.seekTimeDuration, onKeyboardSeekRequested]), !menusOpen && canSeek);

    useShortcut('seekBackward', React.useCallback((combo) => {
        const seekDuration = combo === 1 ? settings.seekShortTimeDuration : settings.seekTimeDuration;
        onKeyboardSeekRequested(-seekDuration);
    }, [settings.seekShortTimeDuration, settings.seekTimeDuration, onKeyboardSeekRequested]), !menusOpen && canSeek);

    useShortcut('mute', React.useCallback(() => {
        video.state.muted === true ? onUnmuteRequested() : onMuteRequested();
    }, [onMuteRequested, onUnmuteRequested, video.state.muted]), !menuOpen);

    useShortcut('volume', React.useCallback((combo) => {
        if (video.state.volume !== null) {
            const volume = combo === 0 ? Math.min(video.state.volume + 5, getVolumeLimit(platform.shell.active)) : Math.max(video.state.volume - 5, 0);
            onVolumeChangeRequested(volume);
        }
    }, [onVolumeChangeRequested, video.state.volume, platform.shell.active]), !menuOpen);

    useShortcut('audioMenu', React.useCallback(() => {
        if (video.state?.audioTracks?.length > 0) {
            toggleAudioMenu();
        } else {
            closeMenus();
        }
    }, [closeMenus, video.state?.audioTracks?.length, toggleAudioMenu]));

    useShortcut('infoMenu', React.useCallback(() => {
        if (player.metaItem?.type === 'Ready') {
            toggleSideDrawer();
        } else {
            closeMenus();
        }
    }, [closeMenus, player.metaItem?.type, toggleSideDrawer]));

    useShortcut('speedMenu', React.useCallback(() => {
        if (video.state.playbackSpeed !== null) {
            toggleSpeedMenu();
        } else {
            closeMenus();
        }
    }, [closeMenus, video.state.playbackSpeed, toggleSpeedMenu]));

    useShortcut('speed', React.useCallback((combo) => {
        if (video.state.playbackSpeed !== null) {
            onPlaybackSpeedChanged(stepSpeed(video.state.playbackSpeed, combo === 0 ? -1 : 1));
        }
    }, [video.state.playbackSpeed, onPlaybackSpeedChanged]), !menuOpen);

    useShortcut('videoScale', onVideoScaleChanged, !menuOpen && video.state.videoScale !== null);

    const selectedStream = player.selected?.stream;
    const statisticsMenuAvailable = streamingServer?.statistics?.type !== 'Err'
        && typeof selectedStream?.infoHash === 'string';

    const finishDetailsHold = React.useCallback(() => {
        const hold = detailsHold.current;
        if (hold === null) return null;

        detailsHold.current = null;
        if (hold.phase === 'pending') {
            clearTimeout(hold.timer);
        } else {
            closeStatisticsMenu();
        }
        return hold.phase;
    }, [closeStatisticsMenu]);

    const releaseDetailsHold = React.useCallback(() => {
        if (finishDetailsHold() !== 'pending') return;

        if (statisticsMenuAvailable) {
            toggleStatisticsMenu();
        } else {
            closeMenus();
        }
    }, [finishDetailsHold, closeMenus, statisticsMenuAvailable, toggleStatisticsMenu]);

    useShortcut('statisticsMenu', React.useCallback(() => {
        if (detailsHold.current !== null || isPlaybackSpeedHoldActive()) return;

        const hold = { phase: 'pending', timer: null };
        hold.timer = setTimeout(() => {
            hold.phase = 'held';
            hold.timer = null;
            if (statisticsMenuAvailable) {
                closeMenus();
                openStatisticsMenu();
            }
        }, HOLD_DELAY);
        detailsHold.current = hold;
    }, [statisticsMenuAvailable, closeMenus, openStatisticsMenu, isPlaybackSpeedHoldActive]), routeFocused);

    useShortcut('playPrevious', React.useCallback(() => {
        closeMenus();
        onPreviousVideoRequested();
    }, [closeMenus, onPreviousVideoRequested]));

    useShortcut('playNext', React.useCallback(() => {
        closeMenus();
        onNextVideoRequested();
    }, [closeMenus, onNextVideoRequested]));

    // What is open over the video closes first, and only then the player.
    const onStepBack = React.useCallback(() => {
        if (activeMenu !== null) closeMenus();
        else if (nextVideoPopupShown) onDismissNextVideoPopup();
        else if (autoSkip.skipped !== null) autoSkip.close();
        else if (skipPart.offered) skipPart.close();
        else goBack();
    }, [activeMenu, nextVideoPopupShown, autoSkip.skipped, skipPart.offered, closeMenus, onDismissNextVideoPopup, autoSkip.close, skipPart.close, goBack]);
    useHorizontalNavGamepadNavigation(GAMEPAD_HANDLER_ID, onStepBack);

    useShortcut('exit', React.useCallback(() => {
        // When escExitFullscreen is enabled, FullscreenProvider handles the first
        // Escape press by leaving fullscreen. Only skip navigating back in that case,
        // otherwise Escape would never exit the player in windowed mode.
        if (activeMenu === null && !nextVideoPopupShown && autoSkip.skipped === null && !skipPart.offered && settings.escExitFullscreen && fullscreen) {
            return;
        }
        onStepBack();
    }, [activeMenu, nextVideoPopupShown, autoSkip.skipped, skipPart.offered, settings.escExitFullscreen, fullscreen, onStepBack]));

    React.useLayoutEffect(() => {
        if (!routeFocused) {
            finishDetailsHold();
        }

        const onKeyDown = (e) => {
            const keyboardKey = getKeyboardShortcutKey(e);
            if (keyboardKey !== 'Space' || e.repeat) return;
            if (menuOpen || detailsHold.current !== null || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;

            startPlaybackSpeedHold('keyboard');
        };

        const onKeyUp = (e) => {
            const keyboardKeys = getKeyboardShortcutKeys(e);

            if (keyboardKeys.includes('KeyD') || keyboardKeys.includes('D')) {
                releaseDetailsHold();
                return;
            }

            if (!keyboardKeys.includes('Space') && !keyboardKeys.includes('ArrowRight') && !keyboardKeys.includes('ArrowLeft')) return;
            if (e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && keyboardKeys.includes('Space'))) {
                if (keyboardKeys.includes('Space')) finishPlaybackSpeedHold('keyboard');
                return;
            }

            if (keyboardKeys.includes('ArrowRight') || keyboardKeys.includes('ArrowLeft')) {
                releaseKeyboardSeek();
                setImmersed(false);
                setImmersedDebounced(true);
                return;
            }
            if (keyboardKeys.includes('Space')) {
                const phase = finishPlaybackSpeedHold('keyboard');
                if (phase === 'pending' && !menuOpen && video.state.paused !== null) {
                    if (video.state.paused) {
                        onPlayRequested();
                        setSeeking(false);
                    } else {
                        onPauseRequested();
                    }
                }
            }
        };

        const onWheel = (event) => {
            if (menuOpen || video.state.volume === null) return;

            const step = volumeWheel.current(event);
            if (step === -1) {
                onVolumeChangeRequested(Math.max(video.state.volume - 5, 0));
            } else if (step === 1) {
                const maxVolume = getVolumeLimit(platform.shell.active);
                if (video.state.volume < maxVolume) {
                    onVolumeChangeRequested(Math.min(video.state.volume + 5, maxVolume));
                }
            }
        };

        const onMouseDownHold = (e) => {
            if (e.button !== 0) return; // left mouse button only
            if (menuOpen || detailsHold.current !== null) return;
            if (controlBarRef.current && controlBarRef.current.contains(e.target)) return;
            if (e.target instanceof Element && e.target.closest('[data-closes-first], [data-over-the-video]')) return;

            startPlaybackSpeedHold('pointer');
        };

        const onMouseUp = (e) => {
            if (e.button !== 0) return;

            finishPlaybackSpeedHold('pointer');
        };

        const onBlur = () => {
            cancelPlaybackSpeedHold();
            finishDetailsHold();
            flushKeyboardSeek();
            setImmersed(false);
            setImmersedDebounced(true);
        };

        if (routeFocused) {
            window.addEventListener('keyup', onKeyUp);
            window.addEventListener('keydown', onKeyDown);
            window.addEventListener('wheel', onWheel);
            window.addEventListener('mousedown', onMouseDownHold);
            window.addEventListener('mouseup', onMouseUp);
            window.addEventListener('blur', onBlur);
        } else {
            cancelKeyboardSeek();
        }
        return () => {
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('wheel', onWheel);
            window.removeEventListener('mousedown', onMouseDownHold);
            window.removeEventListener('mouseup', onMouseUp);
            window.removeEventListener('blur', onBlur);
        };
    }, [routeFocused, menuOpen, video.state.volume, video.state.paused, platform.shell.active, finishDetailsHold, releaseDetailsHold, cancelKeyboardSeek, flushKeyboardSeek, releaseKeyboardSeek, startPlaybackSpeedHold, finishPlaybackSpeedHold, cancelPlaybackSpeedHold]);

    React.useEffect(() => {
        video.events.on('error', onError);
        video.events.on('ended', onEnded);

        return () => {
            video.events.off('error', onError);
            video.events.off('ended', onEnded);
        };
    }, [onEnded, onError]);

    React.useEffect(() => {
        const onBarMouseUp = () => {
            if (!barPressed.current) return;

            barPressed.current = false;
            setImmersedDebounced(true);
        };

        window.addEventListener('mouseup', onBarMouseUp);
        window.addEventListener('blur', onBarMouseUp);
        pip.window?.addEventListener('mouseup', onBarMouseUp);
        return () => {
            window.removeEventListener('mouseup', onBarMouseUp);
            window.removeEventListener('blur', onBarMouseUp);
            pip.window?.removeEventListener('mouseup', onBarMouseUp);
        };
    }, [pip.window]);

    React.useLayoutEffect(() => {
        return () => {
            clearTimeout(detailsHold.current?.timer);
            setImmersedDebounced.cancel();
            onPlayRequestedDebounced.cancel();
            onPauseRequestedDebounced.cancel();
        };
    }, []);

    const episodes = !metaItemContent ? null : t(isEpg ? 'LIVE_TV_SCHEDULE' : player.seriesInfo ? 'UI_PLAYER_EPISODES' : 'LIBRARY_DETAILS');
    const tools = usePlayerTools({
        episodes,
        fullscreen,
        canFullscreen: fullscreenSupported && !isIOSPWA,
        toggleFullscreen,
        seekable: canSeek,
        seekStep: settings.seekTimeDuration,
        seekBy: onSeekByRequested,
        videoState: video.state,
        stream: player.selected?.stream ?? null,
        previousVideo,
        nextVideo: isEpg ? null : player.nextVideo,
        hasStatistics: statisticsMenuAvailable,
        subtitlesTracks: allSubtitleTracks,
        subtitlesLoading,
        shellCastSupported,
        pip,
        upscaler,
        onMuteRequested,
        onUnmuteRequested,
        onPreviousVideoRequested,
        onNextVideoRequested,
        onVideoScaleChanged,
        onToggleMenu: {
            castDevices: toggleCastDevicesMenu,
            statistics: toggleStatisticsMenu,
            speed: toggleSpeedMenu,
            upscaler: toggleUpscalerMenu,
            subtitles: toggleSubtitlesMenu,
            audio: toggleAudioMenu,
            episodes: toggleSideDrawer,
            options: toggleOptionsMenu,
        },
    });
    const [tallDrawer, setTallDrawer] = React.useState(false);
    const panelOpen = activeMenu === 'episodes' && pip.window === null;
    const panelLeaving = usePanelLeaving(panelOpen, activeMenu !== null);
    const shownMenu = panelLeaving ? 'episodes' : activeMenu;
    const drawerTitle = activeMenu === 'customize' ? t('FILM_ARRANGE') :
        activeMenu === 'liveSync' ? t('SUBTITLES_LIVE_SYNC') :
            shownMenu === 'episodes' ? episodes : tools.available.find(({ menu }) => menu === shownMenu)?.label;
    const barHidden = overlayHidden || controlsWaiting || placingSubtitles;
    React.useEffect(() => {
        if (activeMenu && (!drawerTitle || problem !== null)) closeMenus();
    }, [activeMenu, drawerTitle, problem, closeMenus]);
    const onContextMenu = (event) => {
        if (![video.containerRef, errorRef, bufferingRef].some(({ current }) => current?.contains(event.target))) return;
        event.preventDefault();
        openOptionsMenu();
    };
    const hdr = video.state.hdrInfo?.gamma;

    return (
        <div ref={playerRef} className={classnames(styles['player-container'], { [styles['overlayHidden']]: overlayHidden })}
            onContextMenu={onContextMenu}
            onFocus={onContainerMouseMove}
            onMouseDown={onContainerMouseDown}
            onMouseMove={onContainerMouseMove}
            onMouseOver={onContainerMouseMove}
            onMouseLeave={onContainerMouseLeave}>
            <Video
                ref={video.containerRef}
                className={styles['layer']}
                fontFamily={subtitlesFontFamily}
                onClick={onVideoClick}
                onDoubleClick={onVideoDoubleClick}
            />
            {
                !video.state.loaded ?
                    <LoadingPicture className={styles['layer']} url={metaItemContent?.background || getKnownArt(id)?.background} />
                    :
                    null
            }
            {
                videoLoading && !video.state.loaded && problem === null ?
                    <Buffering
                        ref={bufferingRef}
                        className={classnames(styles['layer'], styles['buffering-layer'])}
                        logo={heading.logo}
                        name={heading.title}
                        title={joinEpisodeParts(heading.subtitle)}
                        progress={statistics.progress}
                        statistics={loadingStatisticsEnabled && statisticsMenuAvailable && statistics.infoHash !== null ? statistics : null}
                    />
                    :
                    null
            }
            {
                problem !== null ?
                    <Error
                        ref={errorRef}
                        className={classnames(styles['layer'], styles['error-layer'])}
                        stream={video.state.stream}
                        {...problem}
                        message={isTorrent && streamingServerOffline
                            ? t('SETTINGS_SERVER_UNAVAILABLE')
                            : t('PLAYER_VIDEO_ERROR_' + problem.code, { defaultValue: problem.message })}
                        onBack={goBack}
                        onRetry={onRetry}
                        onOtherSource={sourcesPath !== null ? () => returnTo(sourcesPath) : null}
                    />
                    :
                    null
            }
            {
                activeMenu && drawerTitle && problem === null ?
                    <div className={styles['layer']} />
                    :
                    null
            }
            <nav className={styles['nav-bar-layer']} onMouseDown={onBarMouseDown}>
                <Button className={styles['back']} aria-label={t('BACK')} onClick={goBack}>
                    <Icon name={'chevron-back'} className={styles['back-icon']} />
                </Button>
                {!tallDrawer && (hdr === 'pq' || hdr === 'hlg') && <bdi>{hdr === 'pq' ? 'HDR10' : 'HLG'}</bdi>}
                {!tallDrawer && settings.showClockInPlayer && !overlayHidden && <PlayerClock />}
            </nav>
            {
                pip.window !== null ?
                    <PictureInPictureWindow
                        className={classnames(styles['player-container'], { [styles['overlayHidden']]: overlayHidden })}
                        videoClassName={classnames(styles['layer'], videoStyles['video-container'])}
                        pictureInPictureWindow={pip.window}
                        videoRef={video.containerRef}
                        onVideoClick={onVideoClick}
                    />
                    :
                    null
            }
            {
                episodes !== null && !pip.active && problem === null ?
                    <SideHandle
                        icon={isEpg ? 'calendar' : player.seriesInfo ? 'episodes' : 'about'}
                        name={episodes}
                        note={player.seriesInfo ? formatEpisode(player.seriesInfo, t) : null}
                        hidden={barHidden || menusOpen}
                        inert={menusOpen}
                        onClick={toggleSideDrawer}
                    />
                    :
                    null
            }
            <ControlBar
                key={pip.window === null ? 'page' : 'picture-in-picture'}
                ref={controlBarRef}
                container={pip.window?.document.body}
                className={classnames(styles['control-bar-layer'], { [styles['hidden']]: barHidden })}
                paused={video.state.paused}
                clock={clock}
                hidden={barHidden}
                time={keyboardSeekTime}
                heading={currentEpgVideo ? { ...heading, subtitle: [currentEpgVideo.title].filter(Boolean) } : heading}
                duration={video.state.duration}
                volume={video.state.volume}
                muted={video.state.muted}
                playbackSpeed={video.state.playbackSpeed}
                parts={parts}
                seekPreview={seekPreview}
                onPictureAwaited={onPictureAwaited}
                onPlayRequested={onPlayRequested}
                onPauseRequested={onPauseRequested}
                onVolumeChangeRequested={onVolumeChangeRequested}
                onSeekRequested={onSeekRequested}
                seekStep={settings.seekTimeDuration}
                tools={tools.inBar}
                activeMenu={activeMenu}
                live={livePlayback}
                liveTiming={video.state.live}
                seekable={canSeek}
                buffering={videoLoading && !!video.state.loaded}
                menusHidden={pip.window !== null}
                onMouseDown={onBarMouseDown}
                onTouchEnd={onContainerMouseLeave}
            />
            <Indicator
                className={classnames(styles['layer'], styles['indicator-layer'])}
                videoState={video.state}
                subtitlesDelay={subtitlesDelay}
                delayMoves={delayMoves}
                disabled={activeMenu === 'subtitles' || activeMenu === 'speed' || problem !== null}
            />
            <div className={styles['moments']} hidden={pip.window !== null || problem !== null}>
                {nextVideoPopupShown && activeMenu === null && (
                    <NextVideoPopup
                        key={upcomingVideo?.id}
                        metaItem={metaItemContent}
                        nextVideo={upcomingVideo}
                        clock={clock}
                        duration={video.state.duration}
                        playbackSpeed={video.state.playbackSpeed}
                        closing={closing}
                        isEpg={isEpg}
                        onDismiss={onDismissNextVideoPopup}
                        onNextVideoRequested={isEpg ? undefined : onNextVideoRequested}
                    />
                )}
                {autoSkip.skipped !== null && pip.window === null && <SkipPart
                    kind={autoSkip.skipped.kind}
                    isDone={true}
                    offered={true}
                    onClick={autoSkip.goBack}
                    onDismiss={autoSkip.close}
                />}
                {skipPart.shown && autoSkip.skipped === null && <SkipPart
                    kind={partToSkip.kind}
                    toNext={isClosing}
                    offered={skipPart.offered}
                    onClick={onSkipPart}
                    onDismiss={skipPart.close}
                />}
                <SourceNote stream={player.selected?.stream ?? null} time={watchSession.startTime} isDoubtful={doubt !== null} />
                <DoubtNote note={played ? doubt : null} videoId={videoId} />
                {video.state.loaded && video.state.paused && !overlayHidden && !resumeNoteOpen && !offerOpen && <Paused clock={clock} duration={video.state.duration} />}
            </div>
            {/* The menu of the subtitles counts too. */}
            {syncNote && video.state.loaded && activeMenu !== 'subtitles' && pip.window === null && problem === null && <SyncNote {...syncNote} />}
            {/* What a key did, whatever else is told at the same time. */}
            <div className={styles['feedback']} hidden={pip.window !== null || problem !== null}>
                {video.state.volume !== null && <VolumeChangeIndicator muted={video.state.muted} volume={video.state.volume} />}
                <JumpNote jump={jump} />
            </div>
            {
                (resumeNoteOpen || offerOpen) && pip.window === null && problem === null ?
                    <ResumeNote
                        className={classnames(styles['layer'], styles['resume-note-layer'], { [styles['over-the-words']]: offerOpen })}
                        time={offerOpen ? offeredTime : watchSession.startTime}
                        isAgain={offerOpen}
                        onPress={offerOpen ? onOfferTaken : onStartOverRequested}
                        onDismiss={onDismissResumeNote}
                    />
                    :
                    oddMinutes !== null && sourcesPath !== null && pip.window === null && problem === null ?
                        <LengthNote
                            className={classnames(styles['layer'], styles['resume-note-layer'], styles['over-the-words'])}
                            minutes={oddMinutes}
                            onOtherSource={() => returnTo(sourcesPath)}
                            onDismiss={onDismissLengthNote}
                        />
                        :
                        null
            }
            {shownMenu && drawerTitle && problem === null && (
                <Drawer key={shownMenu} onTall={setTallDrawer} title={drawerTitle} side={shownMenu === 'episodes' && pip.window === null} leaving={panelLeaving} container={pip.window?.document.body}>
                    {activeMenu === 'statistics' && <StatisticsMenu {...statistics} />}
                    {activeMenu === 'castDevices' && <CastDevicesMenu devices={castDevices} loading={castDevicesLoading} onDeviceSelected={onCastDeviceSelected} />}
                    {shownMenu === 'episodes' && metaItemContent && (
                        <SideDrawer
                            metaItem={metaItemContent}
                            seriesInfo={player.seriesInfo}
                            isEpg={isEpg}
                            closeSideDrawer={closeMenus}
                            selected={player.selected?.streamRequest?.path?.id}
                            duration={video.state.duration}
                        />
                    )}
                    {activeMenu === 'subtitles' && <SubtitlesMenu clock={clock} offsetAt={liveSyncMenuProps.offsetAt} manualDelay={liveSyncMenuProps.delay} onClose={closeMenus} {...subtitlesMenuProps} />}
                    {activeMenu === 'audio' && (
                        <AudioMenu
                            audioTracks={video.state.audioTracks}
                            selectedAudioTrackId={video.state.selectedAudioTrackId}
                            onAudioTrackSelected={onAudioTrackSelected}
                        />
                    )}
                    {activeMenu === 'speed' && <SpeedMenu playbackSpeed={video.state.playbackSpeed} onPlaybackSpeedChanged={onPlaybackSpeedChanged} />}
                    {activeMenu === 'upscaler' && <UpscalerMenu {...upscaler.menuProps} />}
                    {activeMenu === 'options' && (
                        <OptionsMenu
                            tools={tools.more}
                            episode={!!player.seriesInfo}
                            film={metaItemContent !== null ? toFilm(metaItemContent, { ...player.seriesInfo, id: videoId }) : null}
                            onClose={closeMenus}
                            stream={player.selected?.stream}
                            addon={player.selected?.streamRequest?.base}
                            playbackDevices={playbackDevices}
                            extraSubtitlesTracks={extraSubtitleTracks}
                            selectedExtraSubtitlesTrackId={selectedExtraSubtitleTrackId}
                            onCustomizeRequested={pip.active ? null : openCustomizeMenu}
                        />
                    )}
                    {activeMenu === 'customize' && <CustomizeMenu tools={tools.available} onCloseRequested={closeMenus} />}
                    {activeMenu === 'liveSync' && <LiveSyncSubtitlesModal clock={clock} {...liveSyncMenuProps} onClose={closeMenus} />}
                </Drawer>
            )}
        </div>
    );
};

const PlayerFallback = () => (
    <div className={classnames(styles['player-container'])} />
);

module.exports = withCoreSuspender(Player, PlayerFallback);
