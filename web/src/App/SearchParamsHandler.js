// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useTranslation } = require('react-i18next');
const { createPath, useLocation } = require('react-router');
const { useCore } = require('stremio/core');
const { CONSTANTS, withCoreSuspender, useModelState, usePlatform, useProfile, useToast } = require('stremio/common');
const { getNamedServer, getOwnServer, isFromTheApp, isLeftBehind } = require('stremio/common/ownServer');
const { default: StreamingServerUrlModal } = require('./StreamingServerUrlModal');

const DEFAULT_STREAMING_SERVER_URLS = new Set([
    new URL(CONSTANTS.DEFAULT_STREAMING_SERVER_URL).href,
    new URL('http://localhost:11470').href,
]);
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost']);

const parse = (value) => {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
    } catch (_) {
        return null;
    }
};

const normalize = (value) => parse(value)?.href ?? null;
const loopback = (url) => url.protocol === 'http:' && LOOPBACK_HOSTNAMES.has(url.hostname);
const map = ({ streamingServerUrls }) => ({ streamingServerUrls });

const SearchParamsHandler = () => {
    const { t } = useTranslation();
    const location = useLocation();
    const core = useCore();
    const profile = useProfile();
    const toast = useToast();
    const { shell } = usePlatform();
    const { streamingServerUrls } = useModelState({ model: 'ctx', map: map });

    const { searchParams } = new URL(`${window.location.origin}${createPath(location)}${window.location.search}`);
    const streamingServerUrl = searchParams.getAll('streamingServerUrl').pop() ?? null;
    const [requested, set] = React.useState(null);
    const handledStreamingServerUrlRef = React.useRef(null);
    const isSettledRef = React.useRef(false);
    const isTidyRef = React.useRef(false);

    const apply = React.useCallback((url, { save, notify }) => {
        if (save) {
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'AddServerUrl',
                    args: url,
                },
            });
        }

        core.transport.dispatch({
            action: 'Ctx',
            args: {
                action: 'UpdateSettings',
                args: {
                    ...profile.settings,
                    streamingServerUrl: url,
                },
            },
        });

        if (notify) {
            toast.show({
                type: 'success',
                title: t('SERVER_IN_USE', { url }),
                timeout: 4000,
            });
        }
    }, [core, profile.settings, toast, t]);

    const onConfirm = React.useCallback(() => {
        apply(requested, { save: true, notify: false });
        set(null);
    }, [apply, requested]);

    const onCancel = React.useCallback(() => {
        set(null);
    }, []);

    React.useEffect(() => {
        if (handledStreamingServerUrlRef.current === streamingServerUrl) {
            return;
        }
        handledStreamingServerUrlRef.current = streamingServerUrl ?? null;
        set(null);

        const parsed = parse(streamingServerUrl);
        if (parsed === null) {
            return;
        }

        const normalized = parsed.href;
        const selected = parse(profile.settings.streamingServerUrl);
        if (normalized === selected?.href) {
            return;
        }

        if (loopback(parsed) && selected !== null && !loopback(selected)) {
            // It stays where it was sent, but the server of the app itself can always be chosen again.
            if (normalized === getOwnServer() && !streamingServerUrls.some(({ url }) => normalize(url) === normalized)) {
                core.transport.dispatch({ action: 'Ctx', args: { action: 'AddServerUrl', args: normalized } });
            }
            return;
        }

        if (DEFAULT_STREAMING_SERVER_URLS.has(normalized)) {
            apply(normalized, { save: true, notify: false });
            return;
        }

        // The app names its own server at each start. Only an address that somebody opened is news to them.
        const notify = !shell.active;
        const saved = streamingServerUrls.some(({ url }) => (
            normalize(url) === normalized
        ));
        if (saved) {
            apply(normalized, { save: false, notify });
            return;
        }

        if (loopback(parsed)) {
            apply(normalized, { save: true, notify });
            return;
        }

        set(normalized);
    }, [apply, core.transport, profile.settings.streamingServerUrl, shell.active, streamingServerUrl, streamingServerUrls]);

    // Each person keeps the server of the last time they were here, and after a change of the person the address of the page names
    // none. At the same moment something else can write all the settings with the one of before, like the lock of a profile. So
    // it is asked for until it is really used, and after that a choice by hand stays.
    React.useEffect(() => {
        const named = getNamedServer();
        if (named === null || isSettledRef.current) return;
        const selected = normalize(profile.settings.streamingServerUrl);
        if (selected === null || selected === named || !isFromTheApp(selected, named)) {
            isSettledRef.current = true;
            return;
        }
        apply(named, { save: true, notify: false });
    }, [apply, profile.settings.streamingServerUrl]);

    // Every start at another place left one in the list. Only once, so what is added by hand stays while the app is open.
    React.useEffect(() => {
        const named = getNamedServer();
        if (named === null || isTidyRef.current) return;
        isTidyRef.current = true;
        streamingServerUrls.filter(({ url }) => isLeftBehind(url, named)).forEach(({ url }) => {
            core.transport.dispatch({ action: 'Ctx', args: { action: 'DeleteServerUrl', args: url } });
        });
    }, [core.transport, streamingServerUrls]);

    return requested !== null ?
        <StreamingServerUrlModal
            url={requested}
            onConfirm={onConfirm}
            onCancel={onCancel}
        />
        :
        null;
};

module.exports = withCoreSuspender(SearchParamsHandler);
