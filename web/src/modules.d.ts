declare module '@stremio/stremio-core-web/bridge';

declare module '*.less' {
    const resource: Record<string, string>;
    export = resource;
}

declare module '*.webp';

declare module 'stremio-router';
declare module 'stremio/components/NavBar';
declare module 'stremio/components/ModalDialog';
declare module 'stremio/components/Toggle';
declare module '@stremio/stremio-video/src/withStreamingServer/convertStream' {
    const convertStream: (serverUrl: string | null, stream: Stream, seriesInfo: { season?: number, episode?: number }) => Promise<{ url: string }>;
    export default convertStream;
}
declare module '@stremio/stremio-video/src/subtitlesScale' {
    const toRealSize: (size: number) => number;
    export { toRealSize };
}
declare module '@stremio/stremio-video/src/withHTMLSubtitles/smoothText' {
    type SmoothText = { watch: (elements: HTMLElement[]) => void, clear: () => void };
    const createSmoothText: (layer: HTMLElement) => SmoothText;
    export { createSmoothText };
}
