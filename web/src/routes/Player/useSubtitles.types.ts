// Copyright (C) 2017-2026 Smart code 203358507

import type { Ranked } from 'stremio/common/Subtitles';
import type { TimingSegment } from 'stremio/common/SubtitleSync';
import type { RawSubtitle } from './SubtitlesMenu/LiveSync/types';

export type SubtitleTrack = {
    id: string,
    addonSubtitleId?: string | null,
    lang: string,
    label?: string | null,
    // What the add-on sent beyond the protocol, as texts.
    marks?: Record<string, string>,
    origin?: string,
    url?: string | null,
    fallbackUrl?: string | null,
    embedded?: boolean,
    // What the film says about a subtitle inside it: only the lines in another language, with the sounds, shown by itself.
    forced?: boolean,
    hearing?: boolean,
    preferred?: boolean,
    local?: boolean,
    exclusive?: boolean,
    ass?: boolean,
    buffer?: ArrayBuffer,
};

export type SubtitleSource = 'embedded' | 'external';

type VideoSubtitleState = {
    stream: unknown | null,
    loaded: boolean | null,
    buffering: boolean | null,
    videoParams: unknown | null,
    time: number | null,
    duration: number | null,
    audioTracks: { id: string }[],
    selectedAudioTrackId: string | null,
    subtitlesTracks: SubtitleTrack[],
    selectedSubtitlesTrackId: string | null,
    subtitlesOffset: number | null,
    subtitlesSize: number | null,
    extraSubtitlesTracks: SubtitleTrack[],
    selectedExtraSubtitlesTrackId: string | null,
    extraSubtitlesOffset: number | null,
    extraSubtitlesDelay: number | null,
    extraSubtitlesSize: number | null,
    extraSubtitlesPreview: RawSubtitle[],
    paused: boolean | null,
    assSubtitlesStylingActive: boolean,
};

type VideoEvents = {
    on: (event: string, listener: (...args: any[]) => void) => void,
    off: (event: string, listener: (...args: any[]) => void) => void,
};

type VideoController = {
    events: VideoEvents,
    state: VideoSubtitleState,
    addExtraSubtitlesTracks: (tracks: SubtitleTrack[]) => void,
    addLocalSubtitles: (filename: string, buffer: ArrayBuffer) => void,
    setExtraSubtitlesTiming: (id: string, segments: TimingSegment[] | null, delay?: number, isRead?: boolean) => void,
    setSubtitlesTrack: (id: string | null) => void,
    setExtraSubtitlesTrack: (id: string | null) => void,
    setSubtitlesDelay: (delay: number) => void,
    setSubtitlesSize: (size: number) => void,
    setSubtitlesOffset: (offset: number) => void,
    setSubtitlesTextColor: (color: string) => void,
    setSubtitlesBackgroundColor: (color: string) => void,
    setSubtitlesOutlineColor: (color: string) => void,
    setSubtitlesBold: (bold: boolean) => void,
};

export type UseSubtitlesArgs = {
    player: Player,
    video: VideoController,
    settings: Settings,
    hasPremium: boolean,
    streamStateChanged: (state: Partial<StreamState>) => void,
    menusOpen: boolean,
    routeFocused: boolean,
    closeMenus: () => void,
    closeSubtitlesMenu: () => void,
    toggleSubtitlesMenu: () => void,
    openLiveSyncMenu: () => void,
};

// 'inside': it is a part of the film, and nobody checked it.
// 'no-match': it is for another video. 'unsure': nobody can say.
export type AutoSyncState = 'preparing' | 'idle' | 'syncing' | 'synced' | 'in-sync' | 'inside' | 'no-match' | 'unsure' | 'error';

export type LiveSyncState = 'ready' | 'preparing' | 'disabled';

export type AutoSyncMenuProps = {
    state: AutoSyncState,
    // From 0 to 100. Nothing while there is nothing to tell.
    progress: number | null,
    enabled: boolean,
    onClick: () => void,
};

// What holds a search up: the sound of the film is not there yet, or nobody talks.
export type SyncWait = 'sound' | 'talk';

// How a search ended. 'later': it waits for too long to stay on screen, and goes on by itself.
export type SyncNotice = {
    state: 'synced' | 'switched' | 'in-sync' | 'no-match' | 'unsure' | 'later' | 'error',
    track: SubtitleTrack,
    offset?: number,
    parts?: number,
    wait?: SyncWait | null,
};

// Everything that is said about a sync is said in one place, from its start to its end.
export type SyncNoteProps = {
    state: SyncNotice['state'] | 'preparing' | 'syncing',
    track: SubtitleTrack,
    offset?: number,
    parts?: number,
    wait: SyncWait | null,
    // From 0 to 100. Nothing while there is nothing to tell.
    progress: number | null,
    // What can be taken in the place of one that does not fit.
    next: 'inside' | 'other' | null,
    remaining: number,
    // So many are for another film that this is most likely the wrong video.
    isStrangeVideo: boolean,
    act: () => void,
};

type SubtitlesMenuProps = {
    subtitlesLanguage: string | null,
    secondarySubtitlesLanguage: string | null,
    interfaceLanguage: string,
    subtitlesTracks: SubtitleTrack[],
    selectedSubtitlesTrackId: string | null,
    subtitlesOffset: number | null,
    subtitlesSize: number | null,
    extraSubtitlesTracks: SubtitleTrack[],
    // What is known about the ones of the add-ons, by their ids.
    subtitlesAbout: Map<string, Ranked<SubtitleTrack>>,
    selectedExtraSubtitlesTrackId: string | null,
    extraSubtitlesOffset: number | null,
    extraSubtitlesDelay: number | null,
    extraSubtitlesSize: number | null,
    assSubtitlesStylingActive: boolean,
    liveSync: LiveSyncState | null,
    onSubtitlesTrackSelected: (track: SubtitleTrack | null) => void,
    onExtraSubtitlesTrackSelected: (track: SubtitleTrack | null) => void,
    onSubtitlesOffsetChanged: (offset: number) => void,
    onSubtitlesSizeChanged: (size: number) => void,
    onExtraSubtitlesOffsetChanged: (offset: number) => void,
    onExtraSubtitlesDelayChanged: (delay: number) => void,
    onExtraSubtitlesSizeChanged: (size: number) => void,
    onOpenLiveSync: () => void,
    autoSync: AutoSyncMenuProps | null,
};

type LiveSyncMenuProps = {
    subtitles: RawSubtitle[],
    offsetAt: (time: number | null) => number,
    delay: number,
    onDelayChanged: (delay: number) => void,
};

export type UseSubtitlesResult = {
    streamSubtitles: SubtitleTrack[],
    allSubtitleTracks: SubtitleTrack[],
    extraSubtitleTracks: SubtitleTrack[],
    selectedExtraSubtitleTrackId: string | null,
    subtitlesMenuProps: SubtitlesMenuProps,
    syncNote: SyncNoteProps | null,
    liveSyncMenuProps: LiveSyncMenuProps,
    subtitlesLoading: boolean,
    // What the sync moved and what the viewer added to it, in milliseconds.
    subtitlesDelay: number,
    // How many times the delay was moved by hand.
    delayMoves: number,
};
