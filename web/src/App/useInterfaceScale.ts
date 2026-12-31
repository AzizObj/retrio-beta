// Copyright (C) 2017-2026 Smart code 203358507

import { useCallback, useEffect, useRef } from 'react';
import { useCore } from 'stremio/core';
import { usePlatform } from 'stremio/common/Platform';
import { INTERFACE_SCALES } from 'stremio/common/CONSTANTS';
import { getZoom, normalizeInterfaceScale, setInterfaceScale } from 'stremio/common/interfaceScale';
import useLargestScale, { useScreenWidth } from 'stremio/common/useLargestScale';

type ScaleAction = 'decrease' | 'increase' | 'reset';

const useInterfaceScale = (profile: Profile) => {
    const core = useCore();
    const { shell } = usePlatform();
    const settingsRef = useRef(profile.settings);
    const largest = useLargestScale();
    const largestRef = useRef(largest);
    const zoom = getZoom(Math.min(normalizeInterfaceScale(profile.settings?.interfaceScale), largest), useScreenWidth());

    useEffect(() => {
        settingsRef.current = profile.settings;
    }, [profile.settings]);

    useEffect(() => {
        largestRef.current = largest;
    }, [largest]);

    const changeInterfaceScale = useCallback((action: ScaleAction) => {
        const settings = settingsRef.current;
        if (!settings) return;

        const current = Math.min(normalizeInterfaceScale(settings.interfaceScale), largestRef.current);
        const index = INTERFACE_SCALES.indexOf(current);
        const next = action === 'reset' ? 100 : INTERFACE_SCALES[
            Math.max(0, Math.min(INTERFACE_SCALES.length - 1, index + (action === 'increase' ? 1 : -1)))
        ];
        if (next === settings.interfaceScale || next > largestRef.current) return;

        settingsRef.current = { ...settings, interfaceScale: next };
        core.transport.dispatch({
            action: 'Ctx',
            args: { action: 'UpdateSettings', args: settingsRef.current }
        });
    }, [core.transport]);

    useEffect(() => {
        if (shell.active && !shell.state.initialized) return;
        if (shell.capabilities.nativeInterfaceScale) {
            setInterfaceScale(1);
            shell.send('win-set-interface-scale', { scale: zoom });
        } else {
            setInterfaceScale(zoom / 100);
        }
    }, [zoom, shell]);

    useEffect(() => {
        const onScale = (action: string) => {
            if (action === 'increase' || action === 'decrease' || action === 'reset') {
                changeInterfaceScale(action);
            }
        };
        shell.on('interface-scale', onScale);
        return () => { shell.off('interface-scale', onScale); };
    }, [changeInterfaceScale, shell]);

    return changeInterfaceScale;
};

export default useInterfaceScale;
