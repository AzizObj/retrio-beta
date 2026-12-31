// Copyright (C) 2026 The Noir Authors

const getGroup = ({ behaviorHints }: Stream) => behaviorHints?.bingeGroup;

const getFilename = ({ behaviorHints }: Stream) => behaviorHints?.filename;

const hasSameLabel = (saved: Stream, candidate: Stream): boolean => {
    if (!saved.name || candidate.name !== saved.name) return false;
    const savedLabel = saved.description || saved.title;
    const candidateLabel = candidate.description || candidate.title;
    return Boolean(savedLabel && candidateLabel && savedLabel === candidateLabel);
};

const findSameTorrent = (saved: Stream, candidates: Stream[]): Stream | null => {
    return saved.infoHash && typeof saved.fileIdx === 'number' && candidates.find(({ infoHash, fileIdx }) => infoHash === saved.infoHash && fileIdx === saved.fileIdx) || null;
};

// The same file, whoever has it.
const findSameFile = (saved: Stream, candidates: Stream[]): Stream | null => {
    const filename = getFilename(saved);
    return (filename && candidates.find((candidate) => getFilename(candidate) === filename)) ||
        findSameTorrent(saved, candidates);
};

// The same file, or else the source that is most like it.
const findSameRelease = (saved: Stream, candidates: Stream[]): Stream | null => {
    const sameFile = findSameFile(saved, candidates);
    if (sameFile !== null) return sameFile;

    const group = getGroup(saved);
    const sameGroup = group ? candidates.filter((candidate) => getGroup(candidate) === group) : [];
    // Some add-ons have one group for everything of the same quality, so the label decides there.
    const similar = sameGroup.length > 0 ? sameGroup : candidates;
    return similar.find((candidate) => hasSameLabel(saved, candidate)) ?? sameGroup[0] ?? null;
};

export { findSameFile, findSameRelease, findSameTorrent };
