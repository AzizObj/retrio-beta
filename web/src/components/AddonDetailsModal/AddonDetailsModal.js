// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useTranslation } = require('react-i18next');
const PropTypes = require('prop-types');
const { deepEqual } = require('fast-equals');
const { useCore } = require('stremio/core');
const { default: AskToRemove } = require('stremio/components/AskToRemove');
const ModalDialog = require('stremio/components/ModalDialog');
const { withCoreSuspender } = require('stremio/common/CoreSuspender');
const { usePlatform } = require('stremio/common/Platform');
const { getAddonHost, getConfigureUrl } = require('stremio/common/addonUrl');
const { withoutOldPicture } = require('stremio/common/Films/oldPictures');
const useProfile = require('stremio/common/useProfile');
const { useProfiles } = require('stremio/common/useProfiles');
const AddonDetailsWithRemoteAndLocalAddon = withRemoteAndLocalAddon(require('./AddonDetails'));
const useAddonDetails = require('./useAddonDetails');
const { default: useSecondChance } = require('stremio/common/useSecondChance');
const receivesWatchActivity = require('./receivesWatchActivity');
const styles = require('./styles');

function withRemoteAndLocalAddon(AddonDetails) {
    const withRemoteAndLocalAddon = ({ remoteAddon, localAddon, ...props }) => {
        const addon = remoteAddon !== null && remoteAddon.content.type === 'Ready' ?
            remoteAddon.content.content
            :
            localAddon !== null ?
                localAddon
                :
                null;
        if (addon === null) {
            return null;
        }

        return (
            <AddonDetails
                {...props}
                id={addon.manifest.id}
                name={addon.manifest.name}
                version={addon.manifest.version}
                background={withoutOldPicture(addon.manifest.background)}
                logo={withoutOldPicture(addon.manifest.logo)}
                description={addon.manifest.description}
                types={addon.manifest.types}
                transportUrl={addon.transportUrl}
                official={addon.flags.official}
                receivesWatchActivity={receivesWatchActivity(addon.manifest)}
            />
        );
    };
    withRemoteAndLocalAddon.displayName = 'withRemoteAndLocalAddon';
    return withRemoteAndLocalAddon;
}

const AddonDetailsModal = ({ transportUrl, onCloseRequest }) => {
    const { t } = useTranslation();
    const core = useCore();
    const profile = useProfile();
    const { userProfiles, currentProfile } = useProfiles();
    const platform = usePlatform();
    const [addonDetails, reload] = useAddonDetails(transportUrl);
    const isMissing = addonDetails.remoteAddon?.content.type === 'Err' && addonDetails.localAddon === null;
    useSecondChance(isMissing, reload, true);
    const { localAddon } = addonDetails;
    const remoteAddon = addonDetails.remoteAddon?.content.type === 'Ready' ? addonDetails.remoteAddon.content.content : null;
    const canInstallAddon = remoteAddon !== null && !remoteAddon.manifest.behaviorHints.configurationRequired;
    const canUpgradeAddon = canInstallAddon && localAddon !== null &&
        localAddon.transportUrl === remoteAddon.transportUrl &&
        !localAddon.flags.protected && !remoteAddon.flags.protected &&
        !deepEqual(localAddon.manifest, remoteAddon.manifest);
    const [applyForAll, setApplyForAll] = React.useState(false);
    const [asksToRemove, setAsksToRemove] = React.useState(false);
    const canToggleAddon = localAddon !== null ? !localAddon.flags.protected : canInstallAddon;
    const addonCheckboxes = React.useMemo(() => profile.features.profiles && currentProfile?.isMaster && userProfiles.length > 1 && canToggleAddon ? [
        {
            label: t('ADDON_APPLY_FOR_ALL_PROFILES'),
            checked: applyForAll,
            onChange: () => setApplyForAll((value) => !value),
        }
    ] : [], [profile, userProfiles, currentProfile, canToggleAddon, applyForAll, setApplyForAll, t]);
    const [watchActivityTrusted, setWatchActivityTrusted] = React.useState(false);
    const requiresWatchActivityTrust = canInstallAddon &&
        (localAddon === null || (canUpgradeAddon && !receivesWatchActivity(localAddon.manifest))) &&
        receivesWatchActivity(remoteAddon.manifest);
    const modalCheckboxes = React.useMemo(() => requiresWatchActivityTrust ? [
        {
            label: t('ADDON_WATCH_ACTIVITY_TRUST'),
            checked: watchActivityTrusted,
            onChange: () => setWatchActivityTrusted((value) => !value),
        }
    ] : [], [t, requiresWatchActivityTrust, watchActivityTrusted]);
    const modalButtons = React.useMemo(() => {
        const cancelButton = {
            secondary: true,
            label: t('BUTTON_CANCEL'),
            props: {
                onClick: (event) => {
                    if (typeof onCloseRequest === 'function') {
                        onCloseRequest({
                            type: 'cancel',
                            reactEvent: event,
                            nativeEvent: event.nativeEvent
                        });
                    }
                }
            }
        };
        const configureButton = remoteAddon?.manifest.behaviorHints.configurable ?
            {
                className: styles['configure-button'],
                label: t('ADDON_CONFIGURE'),
                props: {
                    onClick: (event) => {
                        platform.openExternal(getConfigureUrl(transportUrl));
                        if (typeof onCloseRequest === 'function') {
                            onCloseRequest({
                                type: 'configure',
                                reactEvent: event,
                                nativeEvent: event.nativeEvent
                            });
                        }
                    }
                }
            }
            :
            null;
        const updateButton = canUpgradeAddon ?
            {
                className: styles['update-button'],
                label: t('ADDON_UPGRADE'),
                props: {
                    disabled: requiresWatchActivityTrust && !watchActivityTrusted,
                    onClick: () => {
                        if (requiresWatchActivityTrust && !watchActivityTrusted) {
                            return;
                        }
                        core.transport.dispatch({
                            action: 'Ctx',
                            args: {
                                action: 'UpgradeAddon',
                                args: { ...remoteAddon, flags: localAddon.flags }
                            }
                        });
                    }
                }
            }
            :
            null;
        const toggleButton = localAddon !== null ?
            localAddon.flags.protected ? null : ({
                className: styles['uninstall-button'],
                label: applyForAll ? t('ADDON_UNINSTALL_ALL_PROFILES') : t('ADDON_UNINSTALL'),
                props: {
                    onClick: () => setAsksToRemove(true)
                }
            })
            :
            canInstallAddon ?
                ({
                    className: styles['install-button'],
                    label: applyForAll ? t('ADDON_INSTALL_ALL_PROFILES') : t('ADDON_INSTALL'),
                    props: {
                        disabled: requiresWatchActivityTrust && !watchActivityTrusted,
                        onClick: (event) => {
                            if (requiresWatchActivityTrust && !watchActivityTrusted) {
                                return;
                            }
                            if (applyForAll) {
                                core.transport.dispatch({
                                    action: 'Ctx',
                                    args: {
                                        action: 'InstallAddonAllProfiles',
                                        args: remoteAddon
                                    }
                                });
                            } else {
                                core.transport.dispatch({
                                    action: 'Ctx',
                                    args: {
                                        action: 'InstallAddon',
                                        args: remoteAddon
                                    }
                                });
                            }
                            if (typeof onCloseRequest === 'function') {
                                onCloseRequest({
                                    type: 'install',
                                    reactEvent: event,
                                    nativeEvent: event.nativeEvent
                                });
                            }
                        }
                    }
                })
                :
                null;
        const retryButton = isMissing ? { label: t('TRY_AGAIN'), props: { onClick: reload } } : null;
        return [cancelButton, configureButton, toggleButton, updateButton, retryButton].filter(Boolean);
    }, [applyForAll, canInstallAddon, canUpgradeAddon, core, isMissing, reload, localAddon, onCloseRequest, platform, remoteAddon, requiresWatchActivityTrust, t, transportUrl, watchActivityTrusted]);
    const modalBackground = React.useMemo(() => {
        return addonDetails.remoteAddon?.content.type === 'Ready' ? addonDetails.remoteAddon.content.content.manifest.background : null;
    }, [addonDetails.remoteAddon]);
    const onRemove = () => {
        core.transport.dispatch({
            action: 'Ctx',
            args: {
                action: applyForAll ? 'UninstallAddonAllProfiles' : 'UninstallAddon',
                args: localAddon
            }
        });
        if (typeof onCloseRequest === 'function') onCloseRequest({ type: 'uninstall' });
    };

    if (asksToRemove && localAddon !== null) {
        return (
            <AskToRemove
                title={t('ADDONS_REMOVE_ASK', { name: localAddon.manifest.name || localAddon.manifest.id })}
                text={t(applyForAll ? 'ADDONS_REMOVE_ALL_TEXT' : 'ADDONS_REMOVE_TEXT')}
                onRemove={onRemove}
                onClose={() => setAsksToRemove(false)}
            />
        );
    }

    return (
        <ModalDialog className={styles['addon-details-modal-container']} aria-label={t('STREMIO_COMMUNITY_ADDON')} checkboxes={[...modalCheckboxes, ...addonCheckboxes]} buttons={modalButtons} background={modalBackground} onCloseRequest={onCloseRequest}>
            {
                addonDetails.selected === null ?
                    <div className={styles['addon-details-message-container']}>
                        {t('ADDON_LOADING_MANIFEST')}
                    </div>
                    :
                    addonDetails.remoteAddon === null || addonDetails.remoteAddon.content.type === 'Loading' ?
                        <div className={styles['addon-details-message-container']}>
                            {t('ADDON_LOADING_MANIFEST_FROM', { origin: getAddonHost(addonDetails.selected.transportUrl) ?? '' })}
                        </div>
                        :
                        isMissing ?
                            <div className={styles['addon-details-message-container']}>
                                {t('ADDON_LOADING_MANIFEST_FAILED', { origin: getAddonHost(addonDetails.selected.transportUrl) ?? '' })}
                                <div>{t('PLAIN_NO_ANSWER')}</div>
                            </div>
                            :
                            <AddonDetailsWithRemoteAndLocalAddon
                                className={styles['addon-details-container']}
                                remoteAddon={addonDetails.remoteAddon}
                                localAddon={addonDetails.localAddon}
                            />
            }
        </ModalDialog>
    );
};

AddonDetailsModal.propTypes = {
    transportUrl: PropTypes.string,
    onCloseRequest: PropTypes.func
};

const AddonDetailsModalFallback = ({ onCloseRequest }) => {
    const { t } = useTranslation();
    return <ModalDialog
        className={styles['addon-details-modal-container']}
        aria-label={t('STREMIO_COMMUNITY_ADDON')}
        onCloseRequest={onCloseRequest}
    >
        <div className={styles['addon-details-message-container']}>
            {t('ADDON_LOADING_MANIFEST')}
        </div>
    </ModalDialog>;
};

AddonDetailsModalFallback.propTypes = AddonDetailsModal.propTypes;

module.exports = withCoreSuspender(AddonDetailsModal, AddonDetailsModalFallback);
