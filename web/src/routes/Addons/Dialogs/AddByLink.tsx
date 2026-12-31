// Copyright (C) 2026 The Noir Authors

import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { readAddonLink } from 'stremio/common/addonUrl';
import useToast from 'stremio/common/Toast/useToast';
import ModalDialog from 'stremio/components/ModalDialog';
import TextInput from 'stremio/components/TextInput';
import styles from './Dialogs.less';

type Props = {
    onAdd: (transportUrl: string) => void,
    onClose: () => void,
};

const AddByLink = ({ onAdd, onClose }: Props) => {
    const { t } = useTranslation();
    const toast = useToast();
    const inputRef = useRef<HTMLInputElement>(null);

    const onSubmit = () => {
        const url = inputRef.current?.value ?? '';
        const link = readAddonLink(url);
        if (link !== null) onAdd(link);
        else toast.show({ type: 'error', title: t('ADDON_URL_ERROR', { url }), timeout: 10000 });
    };

    return (
        <ModalDialog
            title={t('ADDONS_ADD_BY_LINK')}
            buttons={[
                { secondary: true, label: t('BUTTON_CANCEL'), props: { onClick: onClose } },
                { label: t('ADDON_ADD'), props: { onClick: onSubmit } },
            ]}
            onCloseRequest={onClose}
        >
            <div className={styles['content']}>
                <p className={styles['text']}>{t('ADD_ADDON_DESCRIPTION')}</p>
                <TextInput ref={inputRef} className={styles['link']} type={'text'} placeholder={t('PASTE_ADDON_URL')} autoFocus={true} onSubmit={onSubmit} />
            </div>
        </ModalDialog>
    );
};

export default AddByLink;
