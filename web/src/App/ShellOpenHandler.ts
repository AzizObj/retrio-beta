import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { navigateToRoute } from 'stremio-router';
import { CONSTANTS, useFileDropListener, usePlatform, withCoreSuspender } from 'stremio/common';
import useStreamingServer from 'stremio/common/useStreamingServer';
import useToast from 'stremio/common/Toast/useToast';
import useTorrent from 'stremio/common/useTorrent';

const MAX_TORRENT_SIZE = 16 * 1024 * 1024;
const MAX_ENCODED_TORRENT_SIZE = 4 * Math.ceil(MAX_TORRENT_SIZE / 3);
const TORRENT_FILE_TYPES = ['application/x-bittorrent'] as const;

type TorrentFile = {
    name: string;
    data: string;
};

const ShellOpenHandler = () => {
    const { t } = useTranslation();
    const { shell } = usePlatform();
    const { on, off, send, state: { initialized } } = shell;
    const navigate = useNavigate();
    const location = useLocation();
    const locationRef = useRef(location);
    locationRef.current = location;
    const appReadySentRef = useRef(false);
    const toast = useToast();
    const streamingServer = useStreamingServer();
    const { createTorrent } = useTorrent();
    const [pendingTorrent, setPendingTorrent] = useState<string | number[] | null>(null);

    const onTorrentDrop = useCallback((_file: File, buffer: ArrayBuffer) => {
        if (buffer.byteLength === 0 || buffer.byteLength > MAX_TORRENT_SIZE) {
            toast.show({ type: 'error', title: t('TORRENT_SIZE_ERROR'), timeout: 5000 });
            return;
        }
        setPendingTorrent(Array.from(new Uint8Array(buffer)));
    }, [toast, t]);

    useFileDropListener(TORRENT_FILE_TYPES, onTorrentDrop);

    useEffect(() => {
        const onOpenError = (message: string) => {
            toast.show({ type: 'error', title: message, timeout: 5000 });
        };
        const onOpenMedia = (input: string) => {
            try {
                const { protocol, host, pathname, search, searchParams } = new URL(input);
                if (protocol === CONSTANTS.PROTOCOL) {
                    setPendingTorrent(null);
                    if (host.length) {
                        const transportUrl = `https://${host}${pathname}${search}`;
                        navigate(`/addons?addon=${encodeURIComponent(transportUrl)}`);
                    } else {
                        const query = searchParams.toString();
                        const path = query ? `${pathname}?${query}` : pathname;
                        navigateToRoute(navigate, locationRef.current, path);
                    }
                } else if (protocol === 'magnet:') {
                    setPendingTorrent(input);
                } else {
                    onOpenError(t('MEDIA_LINK_UNSUPPORTED'));
                }
            } catch (_) {
                onOpenError(t('MEDIA_LINK_INVALID'));
            }
        };
        const onOpenTorrent = (file: TorrentFile) => {
            try {
                if (typeof file?.name !== 'string' || !file.name.toLowerCase().endsWith('.torrent')
                    || typeof file.data !== 'string' || file.data.length > MAX_ENCODED_TORRENT_SIZE) {
                    throw new Error('Invalid torrent file.');
                }
                const data = atob(file.data);
                if (data.length === 0 || data.length > MAX_TORRENT_SIZE) {
                    throw new Error('Invalid torrent file size.');
                }
                setPendingTorrent(Array.from(data, (byte) => byte.charCodeAt(0)));
            } catch (_) {
                onOpenError(t('TORRENT_OPEN_ERROR'));
            }
        };

        // A virus scanner took them away. Films play without them, and what does not work any more says nothing by itself.
        const onFilesMissing = (files: unknown) => {
            if (!Array.isArray(files) || files.length === 0) return;
            toast.show({ type: 'error', title: t('FILES_MISSING', { files: files.join(', ') }), message: t('FILES_MISSING_TEXT'), timeout: 20000 });
        };

        on('files-missing', onFilesMissing);
        on('open-media', onOpenMedia);
        on('open-torrent', onOpenTorrent);
        on('open-error', onOpenError);
        return () => {
            off('files-missing', onFilesMissing);
            off('open-media', onOpenMedia);
            off('open-torrent', onOpenTorrent);
            off('open-error', onOpenError);
        };
    }, [on, off, navigate, toast, t]);

    useEffect(() => {
        if (initialized && !appReadySentRef.current) {
            appReadySentRef.current = true;
            send('app-ready');
        }
    }, [initialized, send]);

    useEffect(() => {
        if (pendingTorrent === null || streamingServer.settings === null
            || streamingServer.settings.type === 'Loading') {
            return;
        }
        setPendingTorrent(null);
        if (streamingServer.settings.type === 'Ready') {
            createTorrent(pendingTorrent);
        } else {
            toast.show({
                type: 'error',
                title: t('TORRENT_SERVER_ERROR'),
                timeout: 5000,
            });
        }
    }, [pendingTorrent, streamingServer.settings, createTorrent, toast, t]);

    return null;
};

export default withCoreSuspender(ShellOpenHandler);
