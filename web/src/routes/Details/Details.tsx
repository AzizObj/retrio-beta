// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { useGoBack, useNavigateWithOrigin } from 'stremio-router';
import { HorizontalNavBar } from 'stremio/components/NavBar';
import DelayedRenderer from 'stremio/components/DelayedRenderer';
import { useContentGamepadNavigation } from 'stremio/services/GamepadNavigation';
import { useProfile, useStateAhead, withCoreSuspender } from 'stremio/common';
import { isKeptLink, toFilm } from 'stremio/common/Downloads';
import { isWithoutFilms, useFilmsProblem, useNameplate } from 'stremio/common/Films';
import { asName, formatEpisodeLine, getEpisodeName, hidesSpoiler } from 'stremio/common/format';
import { getMinutesLeft, useTitlePlaces } from 'stremio/common/WatchProgress';
import useMediaQuery from 'stremio/common/useMediaQuery';
import useSecondChance from 'stremio/common/useSecondChance';
import screenSizes from 'stremio/common/screen-sizes.less';
import isUnanswered from './isUnanswered';
import useDetails from './useDetails';
import useSeason from './useSeason';
import useEpisodeNavigation from './useEpisodeNavigation';
import useDirectEpisode from './useDirectEpisode';
import useOpeningEpisode from './useOpeningEpisode';
import useLiveChannel from './useLiveChannel';
import useExternalPlayerCallback from './useExternalPlayerCallback';
import useDetailsActions from './useDetailsActions';
import usePrimaryAction from './usePrimaryAction';
import SourceLine from './Sources/SourceLine';
import { isWithoutAnswer } from './Streams/useStreamsByAddon';
import usePlayRequest from './usePlayRequest';
import useReadyLink from './useReadyLink';
import useHeroCollapse from './useHeroCollapse';
import { rememberArt, rememberEpisode, rememberName } from 'stremio/common/filmNames';
import useMetaLinks from 'stremio/common/useMetaLinks';
import Background from './Background';
import HeroArt from './HeroArt';
import Hero from './Hero';
import Actions from './Actions';
import type { PrimaryAction } from './Actions';
import Toolbar from './Actions/Toolbar';
import Videos from './Videos';
import type { ScrollMemory } from './Videos';
import Streams from './Streams';
import useScales from './Streams/useScales';
import usePickSource from './Streams/usePickSource';
import Sources from './Sources';
import Deck from './Deck';
import DownloadCard from './Deck/DownloadCard';
import SourceSlot from './Deck/SourceSlot';
import Stage from './Stage';
import Episodes from './Stage/Episodes';
import Live from './Live';
import Placeholder from './Placeholder';
import Panel from './Panel';
import Buffering from 'stremio/routes/Player/Buffering';
import LoadingPicture from 'stremio/routes/Player/LoadingPicture';
import Message from 'stremio/components/Message';
import Moment from 'stremio/components/Moment';
import styles from './Details.less';

const GAMEPAD_HANDLER_ID = 'metadetails';

const useIsMobile = () => useMediaQuery(`(max-width: ${screenSizes.xxsmall})`);

const LivePlaceholder = () => {
    const { t } = useTranslation();
    const isMobile = useIsMobile();

    return (
        <div className={styles['content']}>
            <Placeholder className={styles['hero']} variant={'live'} />
            <Panel ariaLabel={t('LIVE_TV_SCHEDULE')} header={<Placeholder variant={'guide'} />}>
                <Placeholder variant={isMobile ? 'agenda' : 'timeline'} />
            </Panel>
        </div>
    );
};

type MetaHeroArtProps = {
    metaItem: MetaItemMetaDetails,
    video: Video | null,
    hideSpoilers: boolean,
};

const MetaHeroArt = ({ metaItem, video, hideSpoilers }: MetaHeroArtProps) => {
    const { t } = useTranslation();
    const { name, logo } = useNameplate(metaItem);

    if (video === null) {
        return (
            <HeroArt art={metaItem.background} logo={logo} name={name} />
        );
    }

    return (
        <HeroArt
            art={metaItem.background}
            still={video.thumbnail}
            logo={logo}
            name={name}
            label={
                typeof video.season === 'number' && typeof video.episode === 'number' ?
                    `${asName(name)} · ${t('SEASON_NUMBER', { season: video.season })} · ${t('EPISODE')} ${video.episode}`
                    :
                    name
            }
            title={getEpisodeName(video, t)}
            blurred={typeof video.thumbnail === 'string' && video.thumbnail.length > 0 && hidesSpoiler(video, hideSpoilers)}
        />
    );
};

type HeroContentProps = {
    metaItem: MetaItemMetaDetails | null,
    placeholder: 'hero' | 'episode',
    problem: string | null,
    // What can be done about it.
    notice: React.ReactNode,
    video: Video | null,
    minutesLeft: number | null,
    ratingInfo: MetaDetails['ratingInfo'],
    primary: PrimaryAction | null,
    // What stands under the buttons.
    footer: React.ReactNode,
    actions: ReturnType<typeof useDetailsActions>,
    watched: boolean | undefined,
    onToggleWatched: () => void,
    isMobile: boolean,
};

const HeroContent = ({ metaItem, placeholder, problem, notice, video, minutesLeft, ratingInfo, primary, footer, actions, watched, onToggleWatched, isMobile }: HeroContentProps) => {
    const { share } = useMetaLinks(metaItem?.links);

    if (problem !== null) {
        return (
            <DelayedRenderer delay={500}>
                {notice ?? <Message label={problem} />}
            </DelayedRenderer>
        );
    }

    if (metaItem === null) {
        return (
            <Placeholder variant={placeholder} />
        );
    }

    return (
        <Hero key={metaItem.id} metaItem={metaItem} video={video} minutesLeft={minutesLeft} compact={isMobile}>
            <Actions
                primary={primary}
                trailerHref={metaItem.trailerStreams[0]?.deepLinks.player ?? null}
                inLibrary={metaItem.inLibrary}
                onToggleLibrary={actions.toggleLibrary}
                watched={watched}
                onToggleWatched={onToggleWatched}
                ratingInfo={ratingInfo}
                shareUrl={share?.href ?? null}
                toggles={!isMobile}
            />
            {footer}
        </Hero>
    );
};

const Details = () => {
    const { type, id, videoId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const { getStoredOrigin } = useNavigateWithOrigin();
    const { t } = useTranslation();
    const isMobile = useIsMobile();
    const profile = useProfile();
    // For the list of the sources. It opens over the key that the keyboard is on, and that key may not leave before the list is there.
    useStateAhead('streaming_server');
    const rootRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const scrollMemoryRef = useRef<ScrollMemory | null>(null);
    const [details, reload, reloadStreams] = useDetails({ type, id, videoId });
    const answer = details.metaItem?.content.type === 'Ready' ? details.metaItem.content.content : null;
    // Some add-ons answer with an empty title in place of saying that they do not know it.
    const isNameless = answer !== null && answer.name.trim() === '' && answer.videos.length === 0;
    const metaItem = isNameless ? null : answer;
    const nameplate = useNameplate(metaItem);
    React.useEffect(() => rememberName(metaItem?.id, metaItem?.name), [metaItem?.id, metaItem?.name]);
    React.useEffect(() => rememberArt(metaItem?.id, metaItem?.background, metaItem?.logo), [metaItem?.id, metaItem?.background, metaItem?.logo]);
    const metaPath = details.selected?.metaPath ?? null;
    const metaLoading = details.metaItem?.content.type === 'Loading';
    const streamPath = details.selected?.streamPath ?? null;
    const failure = details.metaItem?.content.type === 'Err' ? details.metaItem.content.content : null;
    const didNotAnswer = failure !== null && isUnanswered(failure);
    // Another add-on that does not answer needs no key of TMDB.
    const filmsProblem = useFilmsProblem(didNotAnswer && details.metaItem !== null && isWithoutFilms(details.metaItem));
    useSecondChance(didNotAnswer && filmsProblem === null, reload, true);
    useSecondChance(isWithoutAnswer(details.streams), reloadStreams, true);
    // The core says nothing of the title until it was asked for it.
    const problem = metaPath === null ?
        null
        :
        details.metaItem === null ?
            t('ERR_NO_ADDONS_FOR_META')
            :
            details.metaItem.content.type === 'Err' || isNameless ?
                filmsProblem?.title ?? t(didNotAnswer ? 'DETAILS_NO_ANSWER' : 'ERR_NO_META_FOUND')
                :
                null;
    const isUnknown = problem !== null;
    const notice = filmsProblem ?? (didNotAnswer ? {
        title: t('DETAILS_NO_ANSWER'),
        text: t('DETAILS_NO_ANSWER_TEXT'),
        action: { label: t('TRY_AGAIN'), onClick: reload, isMain: true },
    } : null);
    const video = useMemo(() => {
        if (streamPath === null || metaItem === null) {
            return null;
        }

        // A film can come as the only video of its title. Its page is the page of a film, not of an episode.
        const isFilm = metaItem.videos.length === 1 && metaItem.behaviorHints.defaultVideoId === streamPath.id;
        return isFilm ? null : metaItem.videos.find(({ id }) => id === streamPath.id) ?? null;
    }, [metaItem, streamPath]);
    // The player has a line for an episode of a series, and none for a film.
    const isEpisode = metaItem !== null && metaItem.behaviorHints.defaultVideoId === null;
    React.useEffect(() => rememberEpisode(video?.id, isEpisode ? video : null), [video, isEpisode]);
    const film = useMemo(() => {
        if (metaItem === null) return null;
        // An episode that its series does not list cannot be kept: it would be there as the whole series.
        const isTitle = streamPath === null || streamPath.id === metaItem.id || streamPath.id === metaItem.behaviorHints.defaultVideoId;
        return video !== null || isTitle ? toFilm(metaItem, video) : null;
    }, [metaItem, streamPath, video]);
    const live = useLiveChannel(type, details, metaItem, profile.addons);
    const canMarkWatched = video !== null && details.libraryItem?.state.video_id === video.id && details.libraryItem.state.duration > 0;
    const [season, setSeason] = useSeason();
    const actions = useDetailsActions(metaItem, details.libraryItem);
    const places = useTitlePlaces(id, metaItem, details.libraryItem);

    const opening = useOpeningEpisode({
        enabled: !isMobile && type !== 'movie' && type !== 'tv' && type !== 'channel' &&
            videoId === undefined && season === null && streamPath === null &&
            details.metaItem !== null && details.metaItem.content.type !== 'Err',
        metaItem,
        libraryItem: details.libraryItem,
        places,
    });
    const streamsLoading = streamPath === null && metaPath !== null && ((type === 'movie' && metaLoading) || opening);
    const onStage = !isMobile;
    const streams = useDirectEpisode(video, videoId, metaItem, details.streams, isMobile);

    const playRequested = new URLSearchParams(location.search).get('play') === '1';
    const { scales, isWeighing } = useScales(metaItem, video?.id ?? null, streams);
    const readyId = videoId ?? streamPath?.id;
    const readyLink = useReadyLink(id, readyId, profile.settings.playerType === null);
    const { action: primary, stream: chosen, saved, place, isNewLink, usesReadyLink, isTitleLate, isLooking, ranking } = usePrimaryAction({
        metaItem,
        isUnknown,
        type,
        videoId: streamPath?.id ?? null,
        libraryItem: details.libraryItem,
        places,
        streams,
        canMarkWatched,
        selectedSeason: season,
        readyLink,
        readyId: readyId ?? null,
        scales,
        isWeighing,
    });

    const pickSource = usePickSource({ metaItem, videoId: streamPath?.id ?? null, streams, places, saved, scales });

    const isKept = isKeptLink(readyLink);
    const playing = isKept ? null : chosen;

    // On a wide window one button plays, and the list of the sources stays away until somebody asks for it. It comes by
    // itself when the button has nothing to play, because then it says why.
    const playsWithOneButton = !isMobile;
    const [sourcesOpenFor, setSourcesOpenFor] = useState<string | null>(null);
    const sourcesOpen = streamPath !== null && sourcesOpenFor === streamPath.id;
    const toggleSources = useCallback(() => {
        setSourcesOpenFor(sourcesOpen ? null : streamPath?.id ?? null);
    }, [sourcesOpen, streamPath?.id]);
    // The sources and a kept film do not need the words about the title.
    const hasSources = useMemo(() => streams.some(({ content }) => content.type === 'Ready' && content.content.length > 0), [streams]);
    const listsSources = !playsWithOneButton || sourcesOpen || (primary === null && (metaItem !== null || (isUnknown && hasSources)));

    // On the page of an episode the key is about that episode, and not about the whole series.
    const watched = video !== null ? video.watched : metaItem?.watched;
    const { markVideoWatched, toggleWatched: toggleTitleWatched } = actions;
    const toggleWatched = useCallback(() => {
        if (video !== null) markVideoWatched(video, !video.watched);
        else toggleTitleWatched();
    }, [video, markVideoWatched, toggleTitleWatched]);
    usePlayRequest({
        requested: playRequested,
        routeVideoId: videoId,
        streamId: usesReadyLink ? videoId ?? null : streamPath?.id ?? null,
        action: primary,
        isNewLink,
        loading: !usesReadyLink && (metaLoading && !isTitleLate || streamsLoading || videoId !== undefined && streamPath?.id !== videoId),
        location,
        navigate,
    });
    const originPath = useMemo(() => getStoredOrigin(), [getStoredOrigin]);
    const leave = useGoBack(originPath);
    const { fromVideos, openEpisode } = useEpisodeNavigation();

    const videosVisible = streamPath === null && metaPath !== null && !(type === 'movie' && metaItem === null) && notice === null && !opening;
    const [videosMounted, setVideosMounted] = useState(videosVisible);
    if (videosVisible && !videosMounted) {
        setVideosMounted(true);
    }
    const videosSeason = season ?? metaItem?.videos.find((episode) => episode.id === videoId)?.season ?? null;

    useExternalPlayerCallback({ type, id, videoId }, details);
    useContentGamepadNavigation(contentRef, GAMEPAD_HANDLER_ID);
    useHeroCollapse(rootRef, contentRef, isMobile && live.channel === null);

    const onEpisodeSearch = useCallback((season: number, episode: number) => {
        const nextVideoId = encodeURIComponent(`${id}:${season}:${episode}`);
        const pathname = location.pathname.replace(/\/+$/, '');
        const detailsPath = videoId ? pathname.slice(0, pathname.lastIndexOf('/')) : pathname;
        navigate(`${detailsPath}/${nextVideoId}`, { replace: true, state: location.state });
    }, [id, videoId, location.pathname, location.state, navigate]);

    const navBar = (
        <HorizontalNavBar
            className={styles['nav-bar']}
            backButton={true}
            navMenu={true}
            originPath={fromVideos ? undefined : originPath}
            onBackButtonClick={isMobile ? undefined : leave}
        />
    );

    if (playRequested) {
        // While the source is chosen, the player's own loading is shown, so pressing play is one movement to the video.
        return (
            <div className={classNames(styles['details'], styles['play-request'])}>
                <LoadingPicture className={styles['play-request-picture']} url={metaItem?.background} />
                <Buffering
                    className={styles['play-request-loading']}
                    logo={nameplate.logo}
                    name={nameplate.name}
                    title={video !== null ? formatEpisodeLine(video, t) : null}
                    progress={0}
                    starting={true}
                />
                {navBar}
            </div>
        );
    }

    if (live.loading) {
        return (
            <div className={styles['details']}>
                {navBar}
                <LivePlaceholder />
            </div>
        );
    }

    if (live.channel !== null) {
        return (
            <Live
                key={live.channel.id}
                className={styles['details']}
                contentRef={contentRef}
                meta={live.channel}
                streams={details.streams}
                isMobile={isMobile}
                onToggleLibrary={actions.toggleLibrary}
                onRetry={reloadStreams}
            >
                {navBar}
            </Live>
        );
    }

    const videosPanel = videosMounted ?
        <Videos
            key={metaItem?.id}
            hidden={!videosVisible}
            metaItem={metaItem}
            hideSpoilers={profile.settings.hideSpoilers}
            openEpisode={openEpisode}
            error={details.metaItem?.content.type === 'Err'}
            libraryItem={details.libraryItem}
            places={places}
            season={videosSeason}
            onSeasonSelect={setSeason}
            onToggleNotifications={actions.toggleNotifications}
            onMarkVideoWatched={actions.markVideoWatched}
            onMarkSeasonWatched={actions.markSeasonWatched}
            onEpisodeSearch={onEpisodeSearch}
            scrollMemoryRef={scrollMemoryRef}
        />
        :
        null;

    const moment = notice !== null ? <Moment {...notice} /> : null;

    if (onStage) {
        return (
            <Stage
                className={styles['details']}
                contentRef={contentRef}
                navBar={<HorizontalNavBar className={styles['nav-bar']} navMenu={true} onBackButtonClick={leave} />}
                onBack={leave}
                metaItem={metaItem}
                problem={problem}
                notice={moment}
                video={video}
                withPanel={videosVisible}
                deck={isUnknown && primary === null && !hasSources ? null :
                    <Deck
                        metaItem={metaItem}
                        isUnknown={isUnknown}
                        video={video}
                        place={place}
                        primary={primary}
                        inLibrary={metaItem?.inLibrary === true}
                        onToggleLibrary={actions.toggleLibrary}
                        watched={watched}
                        onToggleWatched={toggleWatched}
                        ratingInfo={details.ratingInfo}
                    >
                        {
                            streamPath !== null || streamsLoading ?
                                <React.Fragment>
                                    <DownloadCard
                                        streams={streams}
                                        playing={playing}
                                        ranking={ranking}
                                        scales={scales}
                                        film={film}
                                        waiting={(metaItem === null && !isUnknown) || streamsLoading || isLooking}
                                    />
                                    <SourceSlot
                                        streams={streams}
                                        playing={playing}
                                        scales={scales}
                                        hasSavedLink={primary !== null && !primary.disabled && playing === null}
                                        isKept={isKept}
                                        waiting={(metaItem === null && !isUnknown) || streamsLoading}
                                        open={sourcesOpen}
                                        onToggle={toggleSources}
                                    />
                                </React.Fragment>
                                :
                                null
                        }
                    </Deck>
                }
                sources={
                    streamPath !== null && listsSources ?
                        <Sources
                            key={streamPath.id}
                            streams={streams}
                            playing={playing}
                            waiting={streamsLoading}
                            video={video}
                            type={streamPath.type}
                            canMarkWatched={canMarkWatched}
                            film={film}
                            scales={scales}
                            onPick={pickSource}
                            onClose={sourcesOpen ? toggleSources : undefined}
                            onEpisodeSearch={onEpisodeSearch}
                            onRetry={reloadStreams}
                        />
                        :
                        null
                }
                episodes={
                    metaItem !== null && video !== null ?
                        <Episodes metaItem={metaItem} video={video} places={places} hideSpoilers={profile.settings.hideSpoilers} />
                        :
                        null
                }
                panel={videosPanel}
            />
        );
    }

    return (
        <div ref={rootRef} className={styles['details']}>
            {
                !isMobile ?
                    <Background src={metaItem?.background} />
                    :
                    null
            }
            {navBar}
            <div ref={contentRef} className={styles['content']}>
                {
                    isMobile && metaItem !== null ?
                        <MetaHeroArt metaItem={metaItem} video={video} hideSpoilers={profile.settings.hideSpoilers} />
                        :
                        null
                }
                <div className={styles['hero']}>
                    <HeroContent
                        metaItem={metaItem}
                        problem={problem}
                        notice={moment}
                        placeholder={streamPath !== null && type !== 'movie' ? 'episode' : 'hero'}
                        video={video}
                        minutesLeft={video !== null ? getMinutesLeft(place) : null}
                        ratingInfo={details.ratingInfo}
                        primary={primary}
                        footer={
                            playsWithOneButton && streamPath !== null ?
                                <SourceLine streams={streams} playing={playing} isKept={isKept} open={sourcesOpen} onToggle={toggleSources} />
                                :
                                null
                        }
                        actions={actions}
                        watched={watched}
                        onToggleWatched={toggleWatched}
                        isMobile={isMobile}
                    />
                </div>
                {
                    streamPath !== null && listsSources ?
                        <Streams
                            streams={streams}
                            video={video}
                            type={streamPath.type}
                            canMarkWatched={canMarkWatched}
                            film={film}
                            scales={scales}
                            playing={playing}
                            onPick={pickSource}
                            onBack={sourcesOpen ? toggleSources : undefined}
                            onEpisodeSearch={onEpisodeSearch}
                            onRetry={reloadStreams}
                        />
                        :
                        null
                }
                {
                    streamsLoading && !playsWithOneButton ?
                        <Panel ariaLabel={t('STREAMS')} header={<Placeholder variant={'control'} />}>
                            <Placeholder variant={'streams'} />
                        </Panel>
                        :
                        null
                }
                {videosPanel}
            </div>
            {
                isMobile && metaItem !== null ?
                    <Toolbar
                        inLibrary={metaItem.inLibrary}
                        onToggleLibrary={actions.toggleLibrary}
                        watched={watched}
                        onToggleWatched={toggleWatched}
                        ratingInfo={details.ratingInfo}
                    />
                    :
                    null
            }
            {
                isMobile && metaLoading ?
                    <Placeholder variant={'dock'} />
                    :
                    null
            }
        </div>
    );
};

const DetailsFallback = () => {
    const { type } = useParams();

    return (
        <div className={styles['details']}>
            <HorizontalNavBar
                className={styles['nav-bar']}
                backButton={true}
                navMenu={true}
            />
            {
                type === 'tv' ?
                    <LivePlaceholder />
                    :
                    null
            }
        </div>
    );
};

export default withCoreSuspender(Details, DetailsFallback);
