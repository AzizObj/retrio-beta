// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { isPersonalLink } from 'stremio/common/addonUrl';
import ModalDialog from 'stremio/components/ModalDialog';
import SharePrompt from 'stremio/components/SharePrompt';
import Logo from '../Logo';
import styles from './Dialogs.less';

type Props = {
    addon: Addon,
    onClose: () => void,
};

const ShareAddon = ({ addon, onClose }: Props) => {
    const { t } = useTranslation();
    const { transportUrl, manifest: { id, name, version } } = addon;
    const isPersonal = isPersonalLink(transportUrl);

    return (
        <ModalDialog title={t('SHARE_ADDON')} onCloseRequest={onClose}>
            <div className={styles['content']}>
                <div className={styles['which']}>
                    <Logo className={styles['logo']} addon={addon} />
                    <div className={styles['words']}>
                        <div className={styles['name']} dir={'auto'}>{name || id}</div>
                        {version ? <div className={styles['version']}>{t('ADDONS_VERSION', { version })}</div> : null}
                    </div>
                </div>
                {isPersonal ? <p className={styles['text']}>{t('ADDONS_SHARE_PERSONAL')}</p> : null}
                <SharePrompt url={transportUrl} isPersonal={isPersonal} />
            </div>
        </ModalDialog>
    );
};

export default ShareAddon;
