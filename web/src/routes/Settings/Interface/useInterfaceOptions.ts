import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCore } from 'stremio/core';
import { INTERFACE_SCALES } from 'stremio/common/CONSTANTS';
import { normalizeInterfaceScale } from 'stremio/common/interfaceScale';
import useLargestScale from 'stremio/common/useLargestScale';
import { offeredLanguages, toInterfaceLanguage } from 'stremio/common/offeredLanguages';

const useInterfaceOptions = (profile: Profile) => {
    const { t } = useTranslation();
    const core = useCore();
    const largest = useLargestScale();

    const interfaceLanguageSelect = useMemo(() => ({
        options: offeredLanguages.map(({ name, codes }) => ({
            value: codes[0],
            label: name,
        })),
        value: toInterfaceLanguage(profile.settings.interfaceLanguage),
        onSelect: (value: string) => {
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'UpdateSettings',
                    args: {
                        ...profile.settings,
                        interfaceLanguage: value
                    }
                }
            });
        }
    }), [profile.settings]);

    const interfaceSize = useMemo(() => ({
        value: `${Math.min(normalizeInterfaceScale(profile.settings.interfaceScale), largest)}`,
        // A larger one would not fit in the window.
        options: INTERFACE_SCALES.filter((scale: number) => scale <= largest).map((scale: number) => ({ value: `${scale}`, label: `${t(`UI_SIZE_${scale}`)} · ${scale}%` })),
        onSelect: (value: string) => {
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'UpdateSettings',
                    args: {
                        ...profile.settings,
                        interfaceScale: normalizeInterfaceScale(Number(value))
                    }
                }
            });
        }
    }), [profile.settings, core.transport, largest, t]);

    const hideSpoilersToggle = useMemo(() => ({
        checked: profile.settings.hideSpoilers,
        onClick: () => {
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'UpdateSettings',
                    args: {
                        ...profile.settings,
                        hideSpoilers: !profile.settings.hideSpoilers
                    }
                }
            });
        }
    }), [profile.settings]);

    const gamepadSupportToggle = useMemo(() => ({
        checked: profile.settings.gamepadSupport,
        onClick: () => {
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'UpdateSettings',
                    args: {
                        ...profile.settings,
                        gamepadSupport: !profile.settings.gamepadSupport
                    }
                }
            });
        }
    }), [profile.settings]);

    return {
        interfaceLanguageSelect,
        interfaceSize,
        hideSpoilersToggle,
        gamepadSupportToggle,
    };
};

export default useInterfaceOptions;
