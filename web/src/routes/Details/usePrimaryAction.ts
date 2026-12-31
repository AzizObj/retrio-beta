// Copyright (C) 2017-2026 Smart code 203358507

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useModelState, useProfile } from 'stremio/common';
import { formatEpisode, formatTimeLeft } from 'stremio/common/format';
import { isKeptLink } from 'stremio/common/Downloads';
import { getStreamAddon } from 'stremio/common/savedStreamLink';
import { NO_PLACE, getMinutesLeft, isTrusted, type Places } from 'stremio/common/WatchProgress';
import type { PrimaryAction } from './Actions';
import useStreamPlay from './Streams/useStreamPlay';
import { isBroken, useBrokenSources } from './Streams/brokenSources';
import { getStart } from './Streams/howToStart';
import { rememberStart } from './Streams/openedSource';
import { canBeAnother, hasEpisodes } from './Streams/rightEpisode';
import useRanking from './Streams/useRanking';
import type { Scales } from './Streams/weigh';
import { chooseSource, isLoading } from './chooseSource';
import useSavedStream from './useSavedStream';
import usePatience from './usePatience';
import getEpisodeToPlay from './getEpisodeToPlay';
import useEpisodeNavigation from './useEpisodeNavigation';

type ContinueWatchingPreview = {
    items: { _id: string, state: { videoId: string | null }, deepLinks: LibraryItemDeepLinks }[],
};

// An add-on that searches the internet itself often needs some seconds.
const PATIENCE = 10 * 1000;
// A better quality is worth less time than the source that somebody has already started.
const RANKING_PATIENCE = 4 * 1000;

const STILL_WEIGHING = { stream: null, isSame: false, waits: true, canGoOn: false };

type Options = {
    metaItem: MetaItemMetaDetails | null,
    // No add-on knows the title. Its sources can play all the same.
    isUnknown: boolean,
    // Known before the title itself.
    type: string | undefined,
    // The film or the episode whose sources the page shows. Null on the page with all the episodes.
    videoId: string | null,
    libraryItem: LibraryItem | null,
    places: Places,
    streams: MetaDetails['streams'],
    canMarkWatched: boolean,
    selectedSeason: number | null,
    // The saved link, when it is ready to play. It needs nothing else, not even what the page still loads, unless it can lead to
    // another episode.
    readyLink: string | null,
    // The video of that link: the one of the address. The page can still have the sources of the one before.
    readyId: string | null,
    // What each source is worth for the episode, and whether that can still change.
    scales: Scales,
    isWeighing: boolean,
};

// The one button that plays. It never asks which source: the one of the last time goes on, and otherwise the best one
// plays. Whoever wants another one finds the list next to it.
const usePrimaryAction = ({ metaItem, isUnknown, type, videoId, libraryItem, places, streams, canMarkWatched, selectedSeason, readyLink, readyId, scales, isWeighing }: Options) => {
    const { t } = useTranslation();
    const { settings: { playerType } } = useProfile();
    const continueWatching = useModelState({ model: 'continue_watching_preview', action: null }) as ContinueWatchingPreview;
    const { openEpisode } = useEpisodeNavigation();

    const episode = useMemo(() => {
        return metaItem !== null && videoId === null ? getEpisodeToPlay(metaItem.videos, libraryItem?.state.video_id, places) : null;
    }, [metaItem, videoId, libraryItem, places]);
    // A channel has nothing to be mistaken for, and somebody has looked at a checked source already.
    const isReadyAtOnce = readyLink !== null && readyId !== null && (!canBeAnother(type) || isKeptLink(readyLink) || isTrusted(places[readyId], type === 'movie'));
    const playedId = isReadyAtOnce ? readyId : videoId ?? episode?.id;
    const played = metaItem?.videos.find(({ id }) => id === playedId);
    const place = playedId !== undefined ? places[playedId] ?? NO_PLACE : NO_PLACE;
    // The library knows the source that somebody opened last, also when they only had a look at it. The place has its own.
    const savedLink = useMemo(() => {
        const item = continueWatching.items.find(({ _id, state }) => _id === metaItem?.id && state.videoId === playedId);
        return playerType === null ? place.link ?? item?.deepLinks.player ?? null : null;
    }, [playerType, continueWatching.items, metaItem?.id, playedId, place.link]);
    const { stream: saved, pending: savedPending } = useSavedStream(savedLink);

    const isStarted = place.time > 0;
    const hasSavedLink = videoId !== null && isStarted && savedLink !== null && !isKeptLink(savedLink);
    const isLate = usePatience(streams.some(isLoading), videoId, PATIENCE);
    const isRankingLate = usePatience(streams.some(isLoading), videoId, RANKING_PATIENCE);
    const ranking = useRanking();
    const broken = useBrokenSources();
    const isSavedBroken = saved !== null && isBroken(saved);
    const isChecked = isReadyAtOnce || !canBeAnother(type) || isTrusted(place, type === 'movie');
    const isTitleLate = usePatience(metaItem === null && !isUnknown, videoId, PATIENCE);
    // Until the titles are there, nobody knows which file is the right one.
    const isJudged = !isWeighing && (metaItem !== null || isUnknown || isTitleLate);
    const choice = useMemo(() => chooseSource(streams, {
        saved,
        savedAddon: getStreamAddon(savedLink),
        isStarted,
        isChecked,
        hasSavedLink: hasSavedLink && !isSavedBroken,
        isLate,
        ranking,
        isRankingLate,
        isBroken,
        scales,
    }), [streams, saved, savedLink, isStarted, isChecked, hasSavedLink, isSavedBroken, isLate, ranking, isRankingLate, broken, scales]);
    const { stream, isSame, waits } = isWeighing && !(saved !== null && isStarted && isChecked) && choice.stream !== null ? STILL_WEIGHING : choice;
    const canGoOn = isChecked || isJudged && !savedPending && choice.canGoOn;
    const { href, target, download, play } = useStreamPlay(stream, playerType, { videoId, videoReleased: played?.released, canMarkWatched });

    // An old link can stop working, so the list gets the time to bring the same source again. A torrent never expires.
    const isTorrentSaved = typeof saved?.infoHash === 'string' && !isSavedBroken;
    const usesSavedLink = canGoOn && hasSavedLink && !savedPending && (isTorrentSaved || stream === null && !waits);
    const usesReadyLink = readyLink !== null && readyId === playedId && canGoOn;
    const oldLink = usesReadyLink ? readyLink : usesSavedLink ? savedLink : null;
    // The place of the button is taken until the right source arrives, so the ones next to it do not move.
    const waitsForSources = oldLink === null && (savedPending || waits || hasSavedLink && !canGoOn && !isJudged);
    // A better source can still come. Whoever has a saved link does not wait for it.
    const isLooking = waitsForSources || streams.some(isLoading) && !(ranking !== null ? isRankingLate : isLate);

    // Without the titles of the episodes nobody can say that it is the right one.
    const isKnown = isJudged && metaItem !== null && (scales.hasCompared || !hasEpisodes(type));
    const canChange = streams.some(isLoading);
    const start = useMemo(() => {
        const old = isStarted ? saved : null;
        const next = oldLink !== null ? old : stream;
        return next !== null ? getStart({ stream: next, old, place, isChecked: isChecked && (next === old || isSame), isKnown, canChange, scales }) : null;
    }, [isStarted, saved, oldLink, stream, isSame, place, isChecked, isKnown, canChange, scales]);
    // It begins again, so nothing of the old place is said here.
    const isAgain = start !== null && start.leaves !== null;
    const shownPlace = isAgain ? NO_PLACE : place;

    const action = useMemo((): PrimaryAction | null => {
        const minutes = getMinutesLeft(shownPlace);
        const label = t(isStarted && !isAgain ? 'LIBRARY_RESUME' : 'CTX_PLAY');
        const begin = () => {
            if (playedId !== undefined) rememberStart(playedId, start);
        };
        const timeLeft = minutes !== null ? formatTimeLeft(minutes, t) : null;

        if (waitsForSources) {
            return { label: t('DETAILS_LOOKING_FOR_SOURCES'), disabled: true };
        }

        if (episode !== null && !usesReadyLink) {
            const name = formatEpisode(episode, t, 'EPISODE_ON_CARD');
            return {
                label: name !== null ? `${label} ${name}` : label,
                sublabel: timeLeft,
                href: savedLink && episode.deepLinks.metaDetailsStreams ? `${episode.deepLinks.metaDetailsStreams}?play=1` : null,
                onClick: savedLink ? undefined : () => openEpisode(episode.deepLinks.metaDetailsStreams, selectedSeason ?? (episode.season || null)),
            };
        }

        if (oldLink !== null) {
            return { label, sublabel: timeLeft, href: oldLink, onClick: begin };
        }

        // A line under the button says the whole source, so the button repeats no part of it.
        return (metaItem !== null || isUnknown || isTitleLate) && videoId !== null && stream !== null ?
            { label, sublabel: timeLeft, href, target, download, onClick: () => { begin(); play(); } }
            :
            null;
    }, [metaItem, isUnknown, isTitleLate, videoId, playedId, usesReadyLink, episode, shownPlace, isStarted, isAgain, start, savedLink, oldLink, stream, waitsForSources, href, target, download, play, openEpisode, selectedSeason, t]);

    // The source is null when the list has none that the button plays.
    return { action, stream, saved: isStarted ? saved : null, place: shownPlace, isNewLink: oldLink === null, usesReadyLink, isTitleLate, isLooking, ranking };
};

export default usePrimaryAction;
