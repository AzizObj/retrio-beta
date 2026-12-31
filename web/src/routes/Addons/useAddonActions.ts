// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCore } from 'stremio/core';
import { usePlatform } from 'stremio/common';
import { getConfigureUrl } from 'stremio/common/addonUrl';
import getPlainError from 'stremio/common/plainError';
import receivesWatchActivity from 'stremio/components/AddonDetailsModal/receivesWatchActivity';

// The last thing that was asked of the core about one add-on: under way, or refused with a reason.
export type AddonStatus = { transportUrl: string, installing: boolean, reason: string | null };

type AddonEvent = { transport_url?: string };

const useAddonActions = (openDetails: (transportUrl: string) => void) => {
    const { t } = useTranslation();
    const core = useCore();
    const platform = usePlatform();
    const [status, setStatus] = useState<AddonStatus | null>(null);

    useEffect(() => {
        const onEvent = (name: string, data: AddonEvent) => {
            if (name !== 'AddonInstalled' && name !== 'AddonUninstalled') return;
            setStatus((status) => status?.transportUrl === data?.transport_url ? null : status);
        };
        const onError = (source: { event: string, args?: AddonEvent }, error: { type: string, code: number }) => {
            if (source.event !== 'AddonInstalled' && source.event !== 'AddonUninstalled') return;
            setStatus((status) => status !== null && status.transportUrl === source.args?.transport_url ?
                { ...status, installing: false, reason: t(getPlainError(error) ?? 'GENERIC_ERROR_MESSAGE') }
                :
                status
            );
        };
        core.on('event', onEvent);
        core.on('error', onError);
        return () => {
            core.off('event', onEvent);
            core.off('error', onError);
        };
    }, [core, t]);

    const install = useCallback((addon: Addon) => {
        // One that learns what the person watches is explained first, in its own window.
        if (receivesWatchActivity(addon.manifest)) {
            openDetails(addon.transportUrl);
            return;
        }

        setStatus({ transportUrl: addon.transportUrl, installing: true, reason: null });
        core.transport.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: addon } });
    }, [core, openDetails]);

    const remove = useCallback((addon: Addon) => {
        setStatus({ transportUrl: addon.transportUrl, installing: false, reason: null });
        core.transport.dispatch({ action: 'Ctx', args: { action: 'UninstallAddon', args: addon } });
    }, [core]);

    const configure = useCallback((addon: Addon) => {
        platform.openExternal(getConfigureUrl(addon.transportUrl));
    }, [platform]);

    return { status, install, remove, configure };
};

export default useAddonActions;
