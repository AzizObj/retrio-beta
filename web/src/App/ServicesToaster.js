// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const { useCore } = require('stremio/core');
const { useTranslation } = require('react-i18next');
const { CONSTANTS, useToast, useFileDrop } = require('stremio/common');
const { default: getPlainError } = require('stremio/common/plainError');
const { IMPORT_ROUTE } = require('stremio/routes/Settings/ManageProfiles/ImportAccount/importRoute');

// The app asks for these by itself. Without the internet it only asks again later, and nobody has to be told.
const IN_THE_BACKGROUND = ['AddonsPulledFromAPI', 'UserPulledFromAPI', 'LibrarySyncWithAPIPlanned', 'LibraryItemsPulledFromAPI', 'LibraryItemsPushedToAPI'];

const ServicesToaster = ({ onProfileSwitched } = {}) => {
    const { t } = useTranslation();
    const core = useCore();
    const toast = useToast();
    const filedrop = useFileDrop();

    React.useEffect(() => {
        const onCoreEvent = (name, data) => {
            switch (name) {
                case 'AddonUpgraded': {
                    toast.show({
                        type: 'success',
                        title: t('ADDON_UPGRADED_MSG'),
                        timeout: 4000
                    });
                    break;
                }
                case 'TorrentParsed': {
                    toast.show({
                        type: 'success',
                        title: t('TORRENT_PARSED'),
                        timeout: 4000
                    });
                    break;
                }
                case 'MagnetParsed': {
                    toast.show({
                        type: 'info',
                        title: t('MAGNET_PARSED'),
                        timeout: 4000
                    });
                    break;
                }
                case 'DownloadAdded': {
                    toast.show({
                        type: 'success',
                        title: t('DOWNLOAD_ADDED'),
                        timeout: 4000
                    });
                    break;
                }
                case 'DownloadOpened': {
                    toast.show({
                        type: 'success',
                        title: t('DOWNLOAD_OPENED'),
                        timeout: 4000
                    });
                    break;
                }
                case 'PlayingOnDevice': {
                    toast.show({
                        type: 'success',
                        title: t('STREAM_OPENED_IN', { device: data.device }),
                        timeout: 4000
                    });
                    break;
                }
                case 'AccountImported': {
                    if (!IMPORT_ROUTE.test(window.location.hash)) {
                        toast.show({
                            type: 'success',
                            title: t('SETTINGS_IMPORT_ACCOUNT_TOAST', data.imported),
                            timeout: 4000
                        });
                    }
                    break;
                }
                case 'ProfileSwitched': {
                    if (onProfileSwitched) {
                        onProfileSwitched(data?.uid);
                    } else {
                        window.location.replace('#/');
                    }
                    break;
                }
            }
        };
        const onCoreError = (source, error) => {
            if (source.event === 'UserPulledFromAPI' && source.args.uid === null) return;
            if (source.event === 'LibrarySyncWithAPIPlanned' && source.args.uid === null) return;
            if (error.type === 'Other' && error.code === 3 && source.event === 'AddonInstalled' && source.args.transport_url.startsWith('https://www.strem.io/trakt/addon')) return;

            console.error('Core', source.event, error);
            if (error.type === 'Env' && IN_THE_BACKGROUND.includes(source.event)) return;
            // The page of the profiles says it itself, under the numbers.
            if (source.event === 'ProfileSwitched' && !IMPORT_ROUTE.test(window.location.hash)) return;
            // useTorrent waits for this one, and says which of the two did not open.
            if (source.event === 'TorrentParsed' || source.event === 'MagnetParsed') return;
            // So does the page of signing in.
            if (source.event === 'UserAuthenticated' && window.location.hash.startsWith('#/intro')) return;

            const plain = getPlainError(error);
            toast.show({
                type: 'error',
                title: t('CORE_ERROR'),
                message: plain !== null ? t(plain) : undefined,
                timeout: 4000,
                dataset: {
                    type: 'CoreEvent'
                }
            });
        };
        const onFileDrop = (file, buffer, supported, type) => {
            const isSubtitle = CONSTANTS.SUPPORTED_LOCAL_SUBTITLES.includes(type);
            if (isSubtitle && !window.location.hash.startsWith('#/player')) {
                toast.show({ type: 'info', title: t('FILE_SUBTITLE_NO_FILM'), timeout: 6000 });
            } else if (!supported) {
                toast.show({
                    type: 'error',
                    title: t('FILE_UNSUPPORTED'),
                    message: file.name,
                    timeout: 4000
                });
            }
        };
        core.on('event', onCoreEvent);
        core.on('error', onCoreError);
        filedrop.on('*', onFileDrop);
        return () => {
            core.off('event', onCoreEvent);
            core.off('error', onCoreError);
            filedrop.off('*', onFileDrop);
        };
    }, [core, filedrop, onProfileSwitched, toast, t]);
    return null;
};

module.exports = ServicesToaster;

ServicesToaster.propTypes = {
    onProfileSwitched: PropTypes.func,
};
