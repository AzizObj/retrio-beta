// Copyright (C) 2017-2024 Smart code 203358507

import React, { ChangeEvent, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import isPageCovered from 'stremio/common/closesFirst';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { Button, TextInput } from 'stremio/components';
import styles from './AddItem.less';

type Props = {
    onCancel: () => void;
    handleAddUrl: (url: string) => void;
};

const AddItem = ({ onCancel, handleAddUrl }: Props) => {
    const { t } = useTranslation();
    const routeActive = useRouteActive();
    const [inputValue, setInputValue] = useState('');

    const handleValueChange = useCallback(({ target }: ChangeEvent<HTMLInputElement>) => {
        setInputValue(target.value);
    }, []);

    const onSubmit = useCallback(() => {
        handleAddUrl(inputValue);
    }, [inputValue]);

    // Only the field closes, not the page with it, wherever the keyboard is by now. An open menu hears of it before, on the window.
    useEffect(() => {
        if (!routeActive) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || isPageCovered()) return;
            event.preventDefault();
            event.stopPropagation();
            onCancel();
        };
        document.addEventListener('keydown', onKeyDown, true);
        return () => document.removeEventListener('keydown', onKeyDown, true);
    }, [routeActive, onCancel]);

    return (
        <div className={styles['add-item']}>
            <TextInput
                className={styles['input']}
                autoFocus={true}
                value={inputValue}
                onChange={handleValueChange}
                onSubmit={onSubmit}
                placeholder={t('SETTINGS_SERVER_ADD_URL_PLACEHOLDER')}
            />
            <div className={styles['actions']}>
                <Button className={styles['add']} aria-label={t('ADDON_ADD')} onClick={onSubmit}>
                    <Icon name={'checkmark'} className={styles['icon']} />
                </Button>
                <Button className={styles['cancel']} aria-label={t('BUTTON_CANCEL')} onClick={onCancel}>
                    <Icon name={'close'} className={styles['icon']} />
                </Button>
            </div>
        </div>
    );
};

export default AddItem;
