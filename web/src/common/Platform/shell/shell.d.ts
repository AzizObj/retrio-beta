type WindowVisibility = {
    visible: boolean;
    visibility: number;
    isFullscreen: boolean;
};

type WindowState = {
    state: number;
};

type MediaStatus = {
    paused: boolean;
};

interface Shell {
    active: boolean,
    capabilities: ShellCapabilities,
    state: ShellState,
    on: (name: string, listener: (arg: any) => void) => void;
    off: (name: string, listener: (arg: any) => void) => void;
    send: (method: string, ...args: (string | number | boolean | object)[]) => void;
}

type ShellCapabilities = {
    gpuVideoProcessing: boolean;
    nativeAssSubtitles: boolean;
    discord: boolean;
    subtitleFonts: boolean;
    subtitleSync: boolean;
    introFinder: boolean;
    seekPreview: boolean;
    syncFolder: boolean;
    upscaler: boolean;
    cacheDirectoryPicker: boolean;
    nativeInterfaceScale: boolean;
    mpvConfig: boolean;
    audioPassthrough: boolean;
    pictureInPicture: boolean;
};

type ShellState = {
    initialized: boolean;
    version: string | null;
    streamingServerUrl: string | null;
    mpvConfig: string | null;
    windowClosed: boolean;
    windowHidden: boolean;
};
