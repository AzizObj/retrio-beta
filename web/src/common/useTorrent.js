// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useTranslation } = require('react-i18next');
const magnet = require('magnet-uri');
const { useCore } = require('stremio/core');
const useToast = require('stremio/common/Toast/useToast');
const useStreamingServer = require('stremio/common/useStreamingServer');

const FILE_TIMEOUT = 20 * 1000;
// The server looks for people with the files for 90 seconds.
const LINK_TIMEOUT = 95 * 1000;

const useTorrent = () => {
    const { t } = useTranslation();
    const core = useCore();
    const streamingServer = useStreamingServer();
    const toast = useToast();
    const createTorrentTimeout = React.useRef(null);
    const parsingToastId = React.useRef(null);
    const createTorrent = React.useCallback((torrent) => {
        const isMagnet = typeof torrent === 'string';
        const timeout = isMagnet ? LINK_TIMEOUT : FILE_TIMEOUT;
        toast.remove(parsingToastId.current);
        parsingToastId.current = toast.show({
            type: 'success',
            title: t(isMagnet ? 'LINK_LOADING' : 'TORRENT_OPENING_FILE'),
            timeout
        });
        core.transport.dispatch({
            action: 'StreamingServer',
            args: {
                action: 'CreateTorrent',
                args: torrent
            }
        });
        clearTimeout(createTorrentTimeout.current);
        createTorrentTimeout.current = setTimeout(() => {
            createTorrentTimeout.current = null;
            toast.remove(parsingToastId.current);
            toast.show({
                type: 'error',
                title: t(isMagnet ? 'TORRENT_LINK_FAILED' : 'TORRENT_FILE_FAILED'),
                timeout: 8000
            });
        }, timeout);
    }, [core.transport, toast, t]);
    // Whether this one waits for a torrent. The answer comes to everybody.
    const stopWaiting = React.useCallback(() => {
        if (createTorrentTimeout.current === null) return false;
        clearTimeout(createTorrentTimeout.current);
        createTorrentTimeout.current = null;
        toast.remove(parsingToastId.current);
        return true;
    }, [toast]);
    const onFailed = React.useCallback(() => {
        if (stopWaiting()) toast.show({ type: 'error', title: t('TORRENT_OPEN_ERROR'), timeout: 8000 });
    }, [stopWaiting, toast, t]);
    const createTorrentFromMagnet = React.useCallback((text) => {
        const parsed = magnet.decode(text);
        if (parsed && typeof parsed.infoHash === 'string') {
            createTorrent(text);
        }
    }, [createTorrent]);
    React.useEffect(() => {
        if (streamingServer.torrent !== null) {
            const [, { type }] = streamingServer.torrent;
            if (type === 'Ready') {
                stopWaiting();
            } else if (type === 'Err') {
                onFailed();
            }
        }
    }, [streamingServer.torrent, stopWaiting, onFailed]);
    // A file or a link that can't be read never gets to the server.
    React.useEffect(() => {
        const onError = ({ event }) => {
            if (event === 'TorrentParsed' || event === 'MagnetParsed') onFailed();
        };
        core.on('error', onError);
        return () => core.off('error', onError);
    }, [core, onFailed]);
    React.useEffect(() => {
        return () => clearTimeout(createTorrentTimeout.current);
    }, []);
    return {
        createTorrent,
        createTorrentFromMagnet
    };
};

module.exports = useTorrent;
