// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import styles from './LinkRow.less';

type Props = {
    label: string,
    href?: string,
    onClick?: () => void,
};

const LinkRow = ({ label, href, onClick }: Props) => {
    const { t } = useTranslation();
    // A page of the app opens here, everything else in the browser.
    const isInside = href?.startsWith('#') === true;

    return (
        <Button className={styles['link-row']} title={label} href={href} target={href && !isInside ? '_blank' : undefined} onClick={onClick}>
            <div className={styles['label']} dir={'auto'}>{label}</div>
            {
                isInside ?
                    <div className={styles['icon']}>
                        <Icon className={styles['onward']} name={'chevron-forward'} />
                    </div>
                    :
                    <div className={styles['icon']} role={'img'} aria-label={t('SETTINGS_OPENS_IN_NEW_TAB')}>
                        <Icon className={styles['svg']} name={'open-in-browser'} />
                    </div>
            }
        </Button>
    );
};

export default LinkRow;
