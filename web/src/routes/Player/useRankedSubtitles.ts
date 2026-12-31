// Copyright (C) 2026 The Noir Authors

import { useMemo, useRef } from 'react';
import { isPart, rankSubtitles, type Checked, type Film, type Ranked } from 'stremio/common/Subtitles';
import { toCode } from 'stremio/common/languages';
import type { SubtitleTrack } from './useSubtitles.types';

type Args = {
    tracks: SubtitleTrack[],
    // The subtitles as the add-ons are installed.
    installed: SubtitleTrack[],
    film: Film,
    // The ones that could not be loaded.
    broken: string[],
    // The ones that were opened, and whether nobody would want them.
    opened: Record<string, boolean>,
    // How much of the talk each of them has in its time, as far as the sync found that out.
    fits: Record<string, number>,
    // Somebody reads the list now, so what is in it stays where it is.
    isOpen: boolean,
};

type RankedSubtitles = {
    // Every subtitle, the best of its language first.
    tracks: SubtitleTrack[],
    // What is known about each of them, by its id.
    about: Map<string, Ranked<SubtitleTrack>>,
};

// A file of the viewer and the ones that came with the source are not up for a comparison, but one of the source can be
// for another film too.
const isOwn = ({ local, exclusive }: SubtitleTrack) => local === true || exclusive === true;
const isWrong = (one?: Ranked<SubtitleTrack>) => one?.fit === 'off' || one?.fit === 'unfit';

const useRankedSubtitles = ({ tracks, installed, film, broken, opened, fits, isOpen }: Args): RankedSubtitles => {
    const last = useRef<RankedSubtitles>({ tracks: [], about: new Map() });

    const ranked = useMemo(() => {
        const about = new Map<string, Ranked<SubtitleTrack>>();
        const others = tracks.filter((track) => !isOwn(track));
        const byLanguage = new Map<string, SubtitleTrack[]>();
        others.forEach((track) => {
            const language = toCode(track.lang);
            byLanguage.set(language, (byLanguage.get(language) ?? []).concat(track));
        });
        const checked: Record<string, Checked> = {};
        Object.keys(fits).forEach((id) => checked[id] = { timing: fits[id] });
        Object.keys(opened).forEach((id) => checked[id] = { ...checked[id], isBroken: opened[id] });
        broken.forEach((id) => checked[id] = { ...checked[id], isBroken: true });
        const options = { film, installed: installed.map(({ id }) => id), everything: others, checked };
        byLanguage.forEach((same) => rankSubtitles(same, options).forEach((one) => about.set(one.track.id, one)));
        const sorted = Array.from(about.values()).map(({ track }) => track);
        const own = tracks.filter(isOwn);
        own.filter(({ id, local }) => local !== true && fits[id] !== undefined)
            .forEach((track) => rankSubtitles([track], options).forEach((one) => about.set(track.id, one)));
        const wrong = own.filter(({ id }) => isWrong(about.get(id)));
        // One of an add-on that was heard to be in time comes before one of the source that nobody heard.
        const isSure = (track: SubtitleTrack) => about.get(track.id)?.fit === 'certain' && about.get(track.id)?.facts.machine !== true && !isPart(track);
        const unsure = own.filter((track) => track.exclusive === true && track.local !== true && !wrong.includes(track) && !isSure(track));
        const first = own.filter((track) => !wrong.includes(track) && !unsure.includes(track));
        return { tracks: first.concat(sorted.filter(isSure), unsure, sorted.filter((track) => !isSure(track)), wrong), about };
    }, [tracks, installed, film, broken, opened, fits]);

    return useMemo(() => {
        const known = isOpen ? last.current.tracks : [];
        if (known.length === 0) return last.current = ranked;
        const place = new Map(known.map(({ id }, index) => [id, index]));
        const at = ({ id }: SubtitleTrack) => place.get(id) ?? known.length;
        // What is said about one stays with its place, or a surer one would stand below the others. Only bad news is told.
        const about = new Map(ranked.about);
        last.current.about.forEach((before, id) => {
            const fit = about.get(id)?.fit;
            if (fit !== undefined && fit !== 'off' && fit !== 'unfit') about.set(id, before);
        });
        return last.current = { tracks: ranked.tracks.slice().sort((a, b) => at(a) - at(b)), about };
    }, [ranked, isOpen]);
};

export default useRankedSubtitles;
