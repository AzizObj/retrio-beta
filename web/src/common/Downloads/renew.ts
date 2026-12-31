// Copyright (C) 2026 The Noir Authors

import { askForSources } from 'stremio/routes/Player/newLink';
import { findSameRelease } from 'stremio/routes/Details/Streams/sameRelease';
import { getDownloadLink } from './askForFilm';
import { readSource, resumeDownload, type Download } from './engine';

// A link works for some hours, and a film can wait longer than that for its turn. So the add-on that gave it is asked
// for the same file again.
const findNewLink = async (id: string): Promise<string> => {
    const source = await readSource(id);
    if (source === null) return '';
    const { base, type, videoId, stream } = source;
    const request = { base, path: { resource: 'stream', type, id: videoId, extra: [] } };
    const streams = await askForSources(request, true, new AbortController().signal);
    const found = findSameRelease(stream, streams.filter((one) => getDownloadLink(one) !== null));
    return found !== null ? getDownloadLink(found) ?? '' : '';
};

const renewDownload = async ({ id, reason }: { id: string, reason?: Download['reason'] | null }) => {
    const link = reason === 'link' || reason === 'kind' ? await findNewLink(id).catch(() => '') : '';
    await resumeDownload(id, link);
};

export default renewDownload;
