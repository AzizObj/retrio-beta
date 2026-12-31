// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import styles from './BackKey.less';

type Props = {
    onClick: () => void,
};

// The way out of a page that fills the window, in its first corner.
const BackKey = ({ onClick }: Props) => {
    const { t } = useTranslation();

    return (
        <Button className={styles['back-key']} activateOnSpace={true} onClick={onClick}>
            <Icon className={styles['icon']} name={'chevron-back'} />
            {t('BACK')}
        </Button>
    );
};

export default BackKey;
