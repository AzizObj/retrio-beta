// Copyright (C) 2017-2023 Smart code 203358507

require('spatial-navigation-polyfill');
const React = require('react');
const { useTranslation } = require('react-i18next');
const { useLocation, useNavigate } = require('react-router');
const { useCore } = require('stremio/core');
const { Routes, useGoBack } = require('stremio-router');
const { Chromecast, ServicesProvider, GamepadProvider } = require('stremio/services');
const { FullscreenProvider, ToastProvider, TooltipProvider, ShortcutsProvider, DiscordProvider, CONSTANTS, useProfile, withCoreSuspender, usePlatform } = require('stremio/common');
const { useFilms } = require('stremio/common/Films');
const { useKeyVault } = require('stremio/common/Ratings');
const { useShellSubtitleFont } = require('stremio/common/SubtitleFonts');
const { toInterfaceLanguage } = require('stremio/common/offeredLanguages');
const { setSeriesAccount } = require('stremio/common/SourceChoice/seriesSource');
const { forgetSources } = require('stremio/routes/Details/Streams/openedSource');
const { setAccount } = require('stremio/common/WatchProgress');
const { PERSON } = require('stremio/common/People');
const { PageArtHost } = require('stremio/components/PageArt');
const { RestoreNote } = require('stremio/common/Backup');
const { DownloadsKeeper, setDownloadsAccount } = require('stremio/common/Downloads');
const SearchParamsHandler = require('./SearchParamsHandler');
const DeepLinkHandler = require('./DeepLinkHandler');
const { default: ShellOpenHandler } = require('./ShellOpenHandler');
const { default: UpdaterBanner } = require('./UpdaterBanner');
const { default: SceneBackdrop } = require('./SceneBackdrop');
const { default: ShortcutsModal } = require('./ShortcutsModal');
const { default: GamepadModal } = require('./GamepadModal');
const { default: ProfileSessionGate } = require('./ProfileSessionGate');
const { default: useInterfaceScale } = require('./useInterfaceScale');
const { default: useQuitOnClose } = require('./useQuitOnClose');
const { default: useServerRestart } = require('./useServerRestart');
const { default: useErrorLog } = require('./useErrorLog');
const { default: Crash } = require('./Crash');
const styles = require('./styles');

const ProtectedRoutes = withCoreSuspender(Routes);
const NAVIGATE_TABS_ROUTES = ['/', '/discover', '/library', '/calendar', '/addons', '/settings'];

const App = () => {
    const core = useCore();
    const profile = useProfile();
    const changeInterfaceScale = useInterfaceScale(profile);
    const { i18n } = useTranslation();
    const { shell } = usePlatform();
    useShellSubtitleFont(shell, profile.settings.subtitlesFont);
    useQuitOnClose(profile.settings.quitOnClose);
    useKeyVault(shell);
    useServerRestart();
    useErrorLog();
    const { pathname, search } = useLocation();
    const navigate = useNavigate();
    const goBack = useGoBack();
    const [gamepadSupportEnabled, setGamepadSupportEnabled] = React.useState(false);
    const services = React.useMemo(() => {
        return {
            chromecast: new Chromecast(),
        };
    }, []);
    // The guide of the keys or the one of the gamepad, never both.
    const [guide, setGuide] = React.useState(null);
    const closeGuide = React.useCallback(() => setGuide(null), []);
    const toggleGuide = React.useCallback((name) => setGuide((open) => open === name ? null : name), []);
    const toggleGamepadGuide = React.useCallback(() => toggleGuide('gamepad'), [toggleGuide]);

    const onShortcut = React.useCallback((name, combo, key) => {
        switch (name) {
            case 'interfaceScale':
                changeInterfaceScale(['decrease', 'increase', 'reset'][combo]);
                break;
            case 'shortcuts':
                toggleGuide('shortcuts');
                break;
            case 'gamepadGuide':
                toggleGuide('gamepad');
                break;
            case 'navigateSearch':
                navigate('/search');
                break;
            case 'navigateTabs': {
                const index = Number(key) - 1;
                if (index >= 0 && index < NAVIGATE_TABS_ROUTES.length)
                    navigate(NAVIGATE_TABS_ROUTES[index]);
                break;
            }
            case 'navigateHistory':
                if (combo === 0) {
                    goBack();
                } else {
                    navigate(1);
                }
                break;
        }
    }, [toggleGuide, changeInterfaceScale, navigate, goBack]);

    React.useEffect(() => {
        const onChromecastStateChange = () => {
            if (services.chromecast.active) {
                services.chromecast.transport.setOptions({
                    receiverApplicationId: CONSTANTS.CHROMECAST_RECEIVER_APP_ID,
                    autoJoinPolicy: chrome.cast.AutoJoinPolicy.PAGE_SCOPED,
                    resumeSavedSession: false,
                    language: null,
                    androidReceiverCompatible: true
                });
            }
        };
        services.chromecast.on('stateChanged', onChromecastStateChange);
        services.chromecast.start();

        window.services = services;
        return () => {
            services.chromecast.stop();
            services.chromecast.off('stateChanged', onChromecastStateChange);
        };
    }, [services]);

    // The pages read the places in the videos, and the downloads, of this account.
    const accountId = profile.auth?.user._id ?? null;
    React.useLayoutEffect(() => {
        setAccount(accountId);
        // Behind the PIN of one person nobody else sees their films.
        setDownloadsAccount(PERSON ?? accountId);
        setSeriesAccount(accountId);
        forgetSources();
    }, [accountId]);

    React.useEffect(() => {
        window.finishBoot?.();
    }, []);

    const language = toInterfaceLanguage(profile.settings.interfaceLanguage);
    React.useEffect(() => {
        document.documentElement.lang = language;
        document.documentElement.dir = i18n.dir(language);
        i18n.changeLanguage(language);
        // Windows shows a few words of the app too, like the menu of its icon.
        shell.send('set-language', language);
    }, [language, i18n, shell.send]);
    const filmsRound = useFilms(language);

    React.useEffect(() => {
        if (typeof profile.settings?.gamepadSupport === 'boolean') {
            setGamepadSupportEnabled(profile.settings.gamepadSupport);
        }
    }, [profile.settings]);

    React.useEffect(() => {
        const onWindowFocus = () => {
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'PullAddonsFromAPI'
                }
            });
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'PullUserFromAPI',
                    args: {}
                }
            });
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'SyncLibraryWithAPI'
                }
            });
            core.transport.dispatch({
                action: 'Ctx',
                args: {
                    action: 'PullNotifications'
                }
            });
        };

        if (window.stremio_server_ipc_key) {
            core.transport.dispatch({
                action: 'StreamingServer',
                args: {
                    action: 'SetIpcKey',
                    args: window.stremio_server_ipc_key,
                },
            });
        }

        onWindowFocus();
        window.addEventListener('focus', onWindowFocus);

        return () => {
            window.removeEventListener('focus', onWindowFocus);
        };
    }, [core.transport]);

    return (
        <ServicesProvider services={services}>
            <ToastProvider className={styles['toasts-container']}>
                <TooltipProvider className={styles['tooltip-container']}>
                    <GamepadProvider enabled={gamepadSupportEnabled} onGuide={toggleGamepadGuide}>
                        <ShortcutsProvider onShortcut={onShortcut}>
                            <FullscreenProvider>
                                <DiscordProvider>
                                    {
                                        guide === 'shortcuts' && <ShortcutsModal onClose={closeGuide}/>
                                    }
                                    {
                                        guide === 'gamepad' && <GamepadModal onClose={closeGuide}/>
                                    }
                                    <SceneBackdrop />
                                    <PageArtHost />
                                    <SearchParamsHandler />
                                    <DeepLinkHandler />
                                    <ShellOpenHandler />
                                    <UpdaterBanner className={styles['updater-banner-container']} />
                                    <DownloadsKeeper />
                                    <RestoreNote />
                                    <ProfileSessionGate>
                                        <Crash place={pathname + search}>
                                            <ProtectedRoutes key={filmsRound} />
                                        </Crash>
                                    </ProfileSessionGate>
                                </DiscordProvider>
                            </FullscreenProvider>
                        </ShortcutsProvider>
                    </GamepadProvider>
                </TooltipProvider>
            </ToastProvider>
        </ServicesProvider>
    );
};

module.exports = withCoreSuspender(App);
