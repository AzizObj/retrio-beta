// Copyright (C) 2017-2024 Smart code 203358507

import React, { useCallback, useMemo } from 'react';
import { getOwnServer } from 'stremio/common/ownServer';
import { useTranslation } from 'react-i18next';
import { Button, RadioButton } from 'stremio/components';
import Icon from '@stremio/stremio-icons/react';
import styles from './Item.less';
import classNames from 'classnames';

type Props = {
    url: string;
    selected: boolean;
    settings: StreamingServer['settings'];
    deleteServerUrl: (url: string) => void;
    selectServerUrl: (url: string) => void;
};

const Item = ({ url, selected, settings, deleteServerUrl, selectServerUrl }: Props) => {
    const { t } = useTranslation();

    const defaultUrl = useMemo(() => url === getOwnServer(), [url]);

    const handleDelete = useCallback(() => {
        deleteServerUrl(url);
        selected && selectServerUrl(getOwnServer());
    }, [url, selected, deleteServerUrl, selectServerUrl]);

    const handleSelect = useCallback(() => {
        selectServerUrl(url);
    }, [url, selectServerUrl]);

    return (
        <div className={styles['item']}>
            <div className={styles['content']}>
                <RadioButton className={styles['selectable']} selected={selected} ariaLabel={url} onChange={handleSelect} disabled={selected} />
                <div className={styles['label']} title={url}>{url}</div>
            </div>
            <div className={styles['actions']}>
                {
                    selected ?
                        <div className={styles['status']}>
                            <div className={classNames(styles['icon'], { [styles['ready']]: settings?.type === 'Ready' }, { [styles['error']]: settings?.type === 'Err' })} />
                            <div className={styles['label']}>
                                {
                                    settings?.type === 'Ready' ?
                                        t('SETTINGS_SERVER_STATUS_ONLINE')
                                        :
                                        settings?.type === 'Err' ?
                                            t('SETTINGS_SERVER_STATUS_ERROR')
                                            :
                                            t('LOADING')
                                }
                            </div>
                        </div>
                        : null
                }
                {
                    !defaultUrl ?
                        <Button className={styles['delete']} aria-label={t('BUTTON_DELETE')} onClick={handleDelete}>
                            <Icon name={'bin'} className={styles['icon']} />
                        </Button>
                        : null
                }
            </div>
        </div>
    );
};

export default Item;
