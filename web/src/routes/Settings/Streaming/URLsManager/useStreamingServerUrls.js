// Copyright (C) 2017-2024 Smart code 203358507

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useCore } from 'stremio/core';
import { useModelState, useSettings, useToast } from 'stremio/common';
import readServerUrl from './readServerUrl';

const useStreamingServerUrls = () => {
    const { t } = useTranslation();
    const core = useCore();
    const [, updateSettings] = useSettings();
    const toast = useToast();
    const ctx = useModelState({ model: 'ctx' });
    const streamingServerUrls = ctx.streamingServerUrls;

    // False when it is not an address.
    const addServerUrl = useCallback((text) => {
        const url = readServerUrl(text);

        if (url !== null) {
            toast.show({
                type: 'success',
                title: t('SERVER_URL_ADDED'),
                timeout: 4000
            });

            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'AddServerUrl',
                    args: url,
                }
            });
        } else {
            toast.show({
                type: 'error',
                title: t('SERVER_URL_ERROR'),
                timeout: 4000
            });
        }
        return url !== null;
    }, [t]);

    const deleteServerUrl = useCallback((url) => {
        core.transport.dispatch({
            action: 'Ctx',
            args: {
                action: 'DeleteServerUrl',
                args: url,
            }
        });
    }, []);
    const selectServerUrl = useCallback((url) => {
        updateSettings({ streamingServerUrl: url });
    }, [updateSettings]);
    const reloadServer = useCallback(() => {
        core.transport.dispatch({
            action: 'StreamingServer',
            args: {
                action: 'Reload'
            }
        });
    }, []);

    return {
        streamingServerUrls,
        addServerUrl,
        deleteServerUrl,
        selectServerUrl,
        reloadServer
    };
};

export default useStreamingServerUrls;
