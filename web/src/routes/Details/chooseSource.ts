// Copyright (C) 2026 The Noir Authors

import pickBest, { isUnbeatable, type Wish as Ranking } from './Streams/pickBest';
import { UNLIKE } from './Streams/likeness';
import { DOUBTFUL, FINE, RIGHT } from './Streams/rightEpisode';
import { findSameFile, findSameRelease } from './Streams/sameRelease';
import { NOTHING_KNOWN, type Scales } from './Streams/weigh';

type Resource = MetaDetails['streams'][number];

type Wish = {
    // The source that played last, and the add-on that gave it.
    saved: Stream | null,
    savedAddon: string | null,
    // Somebody has seen a part of it with that source. Without this, the source only comes from the episode before it.
    isStarted?: boolean,
    // That source is the right episode for sure, or the person took it by hand.
    isChecked?: boolean,
    // The saved link itself plays when nobody has the same source any more.
    hasSavedLink: boolean,
    // The add-ons had their time, and whoever still says nothing is not waited for.
    isLate: boolean,
    // How to rank the sources of a title that nobody has started. Null leaves them as the add-ons gave them.
    ranking: Ranking | null,
    // The add-ons had the time that a better source is worth.
    isRankingLate: boolean,
    isBroken: (stream: Stream) => boolean,
    // What each source is worth for the episode.
    scales?: Scales,
};

type Choice = {
    // Null as long as nothing is chosen, and when only the saved link is left.
    stream: Stream | null,
    // It is the source that played last.
    isSame: boolean,
    // The right source can still come.
    waits: boolean,
    // The source that played last goes on, whoever has a link to it. False when it can be another episode and there is a right
    // one, and as long as that can still turn out.
    canGoOn: boolean,
};

const isLoading = ({ content }: Resource): boolean => content.type === 'Loading';

const getStreams = ({ content }: Resource): Stream[] => content.type === 'Ready' ? content.content : [];

// A link to another app or website is only for whoever has nothing else.
const isPlayable = ({ externalUrl }: Stream): boolean => typeof externalUrl !== 'string';

// The best of all the add-ons. One that can still answer is waited for only while its answer could be better, or while it
// stands above the one that has the best so far.
const chooseRanked = (resources: Resource[], streams: Stream[], ranking: Ranking, scales: Scales, canAnswer: (resource: Resource) => boolean): Stream | null => {
    const [best = null] = pickBest(streams.filter(isPlayable), ranking, scales);
    if (best === null) return null;
    const place = resources.findIndex((resource) => getStreams(resource).includes(best));
    // The one that the person took is there, so not even an add-on above it can change that.
    if (scales.hasChosen && isUnbeatable(best, ranking, scales)) return best;
    const rivals = isUnbeatable(best, ranking, scales) ? resources.slice(0, place) : resources;
    return rivals.some(canAnswer) ? null : best;
};

// The one source that the button plays: the one of the last time, then one like it, then the best that there is. The
// add-ons answer one after the other, and one of them can hang for minutes. So the button waits only for an answer
// that could change what it plays.
const chooseSource = (resources: Resource[], { saved: given, savedAddon, isStarted = true, isChecked = false, hasSavedLink, isLate, ranking, isRankingLate, isBroken, scales = NOTHING_KNOWN }: Wish): Choice => {
    const canAnswer = (resource: Resource) => !isLate && isLoading(resource);
    const isGood = (stream: Stream) => scales.getWorth(stream).grade < DOUBTFUL;
    const all = resources.flatMap(getStreams);
    const working = all.filter((stream) => !isBroken(stream));
    // With nothing else left, a broken one gets another try.
    const streams = working.some(isPlayable) || resources.some(canAnswer) ? working : all;
    // The add-on that gave what the person took for the series gets more time than the rest.
    const canBringBetter = (resource: Resource) => canAnswer(resource) && (!isRankingLate || scales.isAwaited(resource.addon));

    // An add-on finds a file by its number, so what somebody has started can be another episode too. Then it goes on only when
    // nobody has one that is nearer to the right one, or when the person took it by hand.
    const verdict = given !== null && isStarted ? scales.judgeSaved(given) : FINE;
    const isDoubted = verdict.grade >= DOUBTFUL;
    const isLeft = isDoubted && !isChecked && (streams.some((stream) => isPlayable(stream) && scales.getWorth(stream).grade < verdict.grade) || resources.some(canBringBetter));
    const isUnsure = !verdict.sure && !isChecked && resources.some(canBringBetter);
    const canGoOn = !isLeft && !isUnsure;
    const nothing = { stream: null, isSame: false, canGoOn };

    // A source of the episode before this one says nothing about this episode, and less than what the person took by hand for
    // the series.
    const isGoingOn = given !== null && isStarted && !isLeft;
    const isFollowing = isGoingOn || !scales.hasChosen;
    const saved = isFollowing && !isLeft ? given : null;
    const usable = isGoingOn && isDoubted ? streams : isFollowing ? streams.filter(isGood) : [];
    const sameFile = (!isLeft ? usable.find((stream) => stream.lastUsed === true) : null) ?? (saved !== null ? findSameFile(saved, usable) : null);
    // Another add-on can still show that the series is counted in two ways, and then this one can be another episode.
    const goOnWith = (stream: Stream): Choice => !(isGoingOn && isChecked) && !scales.getWorth(stream).sure && resources.some(canBringBetter) ?
        { ...nothing, waits: true }
        :
        { stream, isSame: true, waits: false, canGoOn };
    if (sameFile !== null) return goOnWith(sameFile);

    // Its own add-on knows the source best. The others only have something like it. Next to one that can be another episode, that is
    // one more of these, so it is no better than the file itself, and what the person took by hand was only that file.
    const isAddonAsked = saved !== null && resources.some((resource) => resource.addon.transportUrl === savedAddon && canAnswer(resource));
    const isOnlyThisFile = isDoubted && isChecked;
    const similar = saved !== null && !isAddonAsked && !isOnlyThisFile ?
        findSameRelease(saved, isDoubted ? usable.filter((stream) => scales.getWorth(stream).grade <= verdict.grade) : usable)
        :
        null;
    if (similar !== null) return goOnWith(similar);
    if (hasSavedLink && !isLeft) return { ...nothing, waits: resources.some(canAnswer) };
    if (isAddonAsked) return { ...nothing, waits: true };

    // The person has put the add-ons in order, so the ones below never hold up the ones above them.
    const chooseInOrder = () => {
        const sorted = pickBest(streams.filter(isPlayable), null, scales);
        const [best = null] = sorted;
        if (scales.hasChosen && best !== null && isGood(best)) {
            const { grade, sure, unlikeness } = scales.getWorth(best);
            if (unlikeness < UNLIKE) return grade === RIGHT && sure && unlikeness === 0 || !resources.some(canBringBetter) ? best : null;
            if (resources.some((resource) => scales.isAwaited(resource.addon) && canAnswer(resource))) return null;
        }
        const known = new Set(sorted);
        const findFirst = (isWanted: (stream: Stream) => boolean) =>
            resources.find((resource) => canAnswer(resource) || getStreams(resource).some((stream) => known.has(stream) && isGood(stream) && isWanted(stream)));
        // What the person left soon for another one is only for whoever has nothing else.
        const first = findFirst((stream) => scales.getWorth(stream).unlikeness <= UNLIKE) ?? findFirst(() => true);
        // Nobody has the right episode for sure, so the nearest to it plays.
        if (first === undefined) return best;
        const ofFirst = new Set(getStreams(first));
        return sorted.find((stream) => ofFirst.has(stream)) ?? null;
    };
    const best = ranking !== null ?
        chooseRanked(resources, streams, ranking, scales, canBringBetter)
        :
        chooseInOrder();
    // A website of another app is the last thing to open, when nobody else can bring anything.
    const last = best === null && !streams.some(isPlayable) && !resources.some(canAnswer) ? streams[0] ?? null : best;
    return { stream: last, isSame: false, waits: last === null && resources.some(isLoading), canGoOn };
};

export { chooseSource, isLoading };
