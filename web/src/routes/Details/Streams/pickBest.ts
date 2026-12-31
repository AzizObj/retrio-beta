// Copyright (C) 2026 The Noir Authors

import { UNLIKE } from './likeness';
import readSource, { type SourceFacts } from './readSource';
import { DOUBTFUL, RIGHT, WRONG, type Verdict } from './rightEpisode';
import { NOTHING_KNOWN, type Scales } from './weigh';

// What the person asked of the one button, for whoever has not put the sources in order in an add-on.
type Wish = {
    // Nothing above it is chosen while something at or under it plays: '4K', '1080p'... Null for no limit.
    quality: string | null,
    // In bytes. Null for no limit.
    size: number | null,
    // A source that starts at once comes before a better one that has to be fetched first.
    readyFirst: boolean,
};

// From the best to the least. A quality that could not be read comes after all that could.
const LADDER = ['4K', '1440p', '1080p', '720p', 'SD'];
const rung = (quality: string | null) => quality === null ? LADDER.length : LADDER.indexOf(quality);

const isWithin = ({ quality, size }: SourceFacts, wish: Wish): boolean =>
    (wish.quality === null || quality === null || rung(quality) >= rung(wish.quality)) &&
    (wish.size === null || size === null || size <= wish.size);

// A film somebody recorded in the cinema is the last thing anyone wants, whatever its lines are. One that a computer made
// larger comes after the real ones of the same quality.
const isRecorded = ({ release }: SourceFacts) => release === 'CAM';

// No limit of the settings is worth another episode, or a half of this one.
const getDoubt = (grade: Verdict['grade']) => grade === WRONG ? 2 : grade === DOUBTFUL ? 1 : 0;

// Known to start at once, then not said, then known to wait.
const readiness = ({ ready }: SourceFacts) => ready === true ? 0 : ready === null ? 1 : 2;

// The sources in the order the button tries them. The best picture of another episode is worth nothing, and what the person
// took by hand for the series says more than how they rank the rest. The add-on's own order decides between two that are
// alike, and it is the whole answer when nothing could be read or asked: the list then comes back as it was.
const pickBest = (streams: Stream[], wish: Wish | null, { getWorth, hasChosen }: Scales = NOTHING_KNOWN): Stream[] => {
    const read = streams.map((stream, place) => {
        const [facts, worth] = [readSource(stream), getWorth(stream)];
        // Whoever wants what starts at once wants that more than what they took before.
        const unlikeness = wish?.readyFirst && facts.ready === false ? Math.max(worth.unlikeness, UNLIKE) : worth.unlikeness;
        const isAllowed = wish === null || isWithin(facts, wish) || hasChosen && unlikeness < UNLIKE;
        // A film whose name says nothing is as good as its picture. Only between two pictures that are alike the known one is first.
        const grade = worth.note === null ? RIGHT : worth.grade;
        return { stream, place, facts, grade, isUnknown: worth.grade !== grade, unlikeness, isAllowed };
    });
    const compare = (a: typeof read[number], b: typeof read[number]) => {
        const right = getDoubt(a.grade) - getDoubt(b.grade) ||
            Number(b.isAllowed) - Number(a.isAllowed) ||
            (wish !== null ? Number(isRecorded(a.facts)) - Number(isRecorded(b.facts)) : 0) ||
            a.grade - b.grade || a.unlikeness - b.unlikeness;
        if (right !== 0 || wish === null) return right || a.place - b.place;
        const ready = readiness(a.facts) - readiness(b.facts);
        const quality = rung(a.facts.quality) - rung(b.facts.quality);
        const [first, second] = wish.readyFirst ? [ready, quality] : [quality, ready];
        return first || second || Number(a.isUnknown) - Number(b.isUnknown) || Number(a.facts.upscaled) - Number(b.facts.upscaled) || a.place - b.place;
    };
    return read.sort(compare).map(({ stream }) => stream);
};

// Nothing that comes later can be better than this one, so nobody has to wait for it.
const isUnbeatable = (stream: Stream, wish: Wish, { getWorth, hasChosen }: Scales = NOTHING_KNOWN): boolean => {
    const facts = readSource(stream);
    const { grade, sure, unlikeness } = getWorth(stream);
    if (grade !== RIGHT || !sure) return false;
    if (hasChosen) return unlikeness === 0;
    const isReady = wish.readyFirst ? facts.ready === true : facts.ready !== false;
    return isReady && !isRecorded(facts) && !facts.upscaled && facts.quality === (wish.quality ?? LADDER[0]) && isWithin(facts, wish);
};

export { isUnbeatable };
export type { Wish };
export default pickBest;
