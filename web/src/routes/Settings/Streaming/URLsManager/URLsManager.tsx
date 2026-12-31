// Copyright (C) 2017-2024 Smart code 203358507

import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from 'stremio/components';
import Item from './Item';
import AddItem from './AddItem';
import Icon from '@stremio/stremio-icons/react';
import useStreamingServerUrls from './useStreamingServerUrls';
import styles from './URLsManager.less';

type Props = {
    selectedUrl: string;
    settings: StreamingServer['settings'];
};

const URLsManager = ({ selectedUrl, settings }: Props) => {
    const { t } = useTranslation();
    const [addMode, setAddMode] = useState(false);
    const { streamingServerUrls, addServerUrl, deleteServerUrl, selectServerUrl, reloadServer } = useStreamingServerUrls();

    const onAdd = () => {
        setAddMode(true);
    };

    const addKey = useRef<HTMLDivElement>(null);
    const close = useCallback(() => {
        setAddMode(false);
        addKey.current?.focus({ preventScroll: true });
    }, []);

    const handleAddUrl = useCallback((url: string) => {
        // One that was refused stays in the field, to be corrected.
        if (addServerUrl(url)) close();
    }, [addServerUrl, close]);

    return (
        <div className={styles['wrapper']}>
            <div className={styles['header']}>
                <div className={styles['label']}>{t('URL')}</div>
                <div className={styles['label']}>{t('STATUS')}</div>
            </div>
            <div className={styles['content']}>
                {
                    streamingServerUrls.map((item: StreamingServerUrl) => (
                        <Item
                            key={item.url}
                            url={item.url}
                            selected={item.url === selectedUrl}
                            settings={settings}
                            deleteServerUrl={deleteServerUrl}
                            selectServerUrl={selectServerUrl}
                        />
                    ))
                }
                {
                    addMode ?
                        <AddItem onCancel={close} handleAddUrl={handleAddUrl} />
                        : null
                }
            </div>
            <div className={styles['footer']}>
                <Button ref={addKey} title={t('SETTINGS_SERVER_ADD_URL')} className={styles['add-url']} onClick={onAdd}>
                    <Icon name={'add'} className={styles['icon']} />
                    {t('SETTINGS_SERVER_ADD_URL')}
                </Button>
                <Button className={styles['reload']} title={t('RELOAD')} onClick={reloadServer}>
                    <Icon name={'reset'} className={styles['icon']} />
                    <div className={styles['label']}>{t('RELOAD')}</div>
                </Button>
            </div>
        </div>
    );
};

export default URLsManager;
