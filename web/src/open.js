// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const ReactDOM = require('react-dom/client');
const { HashRouter } = require('react-router-dom');
const i18n = require('i18next');
const { initReactI18next } = require('react-i18next');
const App = require('./App');
const { default: Crash } = require('./App/Crash');
const { default: WebUpdateScreen } = require('./App/WebUpdateScreen');
const { CoreProvider } = require('./core');
const { FileDropProvider, PlatformProvider } = require('./common');
const { getLastAddress } = require('./common/Films');
const { prepareStart } = require('./common/OnDevice');
const { getOwnServer } = require('./common/ownServer');
const { WindowFocusedProvider } = require('./common/useRouteFocused');
const { asName } = require('./common/format');
const { languageLoader, resources } = require('./common/interfaceTranslations');
const { name: os } = require('./common/Platform/device');
const { getStoredLanguage } = require('./common/storedLanguage');

const language = getStoredLanguage();

i18n
    .use(initReactI18next)
    .use(languageLoader)
    .init({
        resources,
        partialBundledLanguages: true,
        load: 'currentOnly',
        react: {
            useSuspense: false
        },
        lng: language,
        fallbackLng: 'en-US',
        interpolation: {
            // React escapes the text. This only keeps a Latin name whole inside an Arabic sentence.
            escapeValue: true,
            escape: (value) => i18n.dir() === 'rtl' && /[a-z]/i.test(value) ? asName(value) : value
        }
    });

document.documentElement.lang = language;
document.documentElement.dir = i18n.dir(language);

const appInfo = {
    appVersion: process.env.VERSION,
    shellVersion: null,
    films: getLastAddress(),
    server: getOwnServer(),
    platform: globalThis.chrome?.webview ? 'desktop' : 'web',
    os,
    notificationTemplates: ['prompt', 'spotlight-intro']
};

prepareStart();

const root = ReactDOM.createRoot(document.getElementById('app'));
root.render(
    <React.StrictMode>
        <PlatformProvider>
            <CoreProvider appInfo={appInfo}>
                <FileDropProvider>
                    <HashRouter>
                        <WindowFocusedProvider>
                            <WebUpdateScreen />
                            <Crash isWhole={true}>
                                <App />
                            </Crash>
                        </WindowFocusedProvider>
                    </HashRouter>
                </FileDropProvider>
            </CoreProvider>
        </PlatformProvider>
    </React.StrictMode>
);
