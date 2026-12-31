// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { MainNavBars } from 'stremio/components';
import Moment from 'stremio/components/Moment';
import styles from './NotFound.less';

const NotFound = () => {
    const { t } = useTranslation();
    return (
        <MainNavBars className={styles['not-found']}>
            <Moment
                className={styles['moment']}
                title={t('PAGE_NOT_FOUND')}
                text={t('PAGE_NOT_FOUND_TEXT')}
                action={{ label: t('PAGE_NOT_FOUND_HOME'), icon: 'home', href: '#/', isMain: true }}
            />
        </MainNavBars>
    );
};

export default NotFound;
