// Copyright (C) 2017-2025 Smart code 203358507

import React, { ChangeEvent, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readAddonLink } from 'stremio/common/addonUrl';
import useToast from 'stremio/common/Toast/useToast';
import { Button, TextInput } from 'stremio/components';
import useAddonDetails from 'stremio/components/AddonDetailsModal/useAddonDetails';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import styles from './Add.less';

type Props = {
    onCancel: () => void;
    onAddUrl: (addon: Addon) => void;
};

const AddAddonItem = ({ onCancel, onAddUrl }: Props) => {
    const { t } = useTranslation();
    const toast = useToast();
    const [inputValue, setInputValue] = useState('');
    const [transportUrl, setTransportUrl] = useState<string | null>(null);

    const [addonDetails] = useAddonDetails(transportUrl);

    const handleValueChange = useCallback(({ target }: ChangeEvent<HTMLInputElement>) => {
        setInputValue(target.value);
        setTransportUrl(null);
    }, []);

    const onError = useCallback((url: string) => {
        toast.show({ type: 'error', title: t('ADDON_URL_ERROR', { url }), timeout: 10000 });
    }, [toast, t]);

    const onSubmit = useCallback(() => {
        if (!inputValue.trim()) return;
        const link = readAddonLink(inputValue);
        if (link !== null) setTransportUrl(link);
        else onError(inputValue);
    }, [inputValue, onError]);

    useEffect(() => {
        if (transportUrl === null) return;
        const content = addonDetails.remoteAddon?.content;
        if (content?.type === 'Ready') {
            onAddUrl(content.content as Addon);
        } else if (content?.type === 'Err') {
            onError(inputValue);
            // The same link can be tried again.
            setTransportUrl(null);
        }
    }, [transportUrl, addonDetails.remoteAddon, onAddUrl]);

    return (
        <div className={classNames(styles['add-item'], styles['item'])}>
            <TextInput
                className={styles['input']}
                value={inputValue}
                onChange={handleValueChange}
                onSubmit={onSubmit}
                placeholder={t('PASTE_ADDON_URL')}
            />
            <div className={styles['actions']}>
                <Button className={styles['add']} aria-label={t('ADDON_ADD')} disabled={transportUrl !== null} onClick={onSubmit}>
                    <Icon name={'checkmark'} className={styles['icon']} />
                </Button>
                <Button className={styles['cancel']} aria-label={t('BUTTON_CANCEL')} onClick={onCancel}>
                    <Icon name={'close'} className={styles['icon']} />
                </Button>
            </div>
        </div>
    );
};

export default AddAddonItem;
