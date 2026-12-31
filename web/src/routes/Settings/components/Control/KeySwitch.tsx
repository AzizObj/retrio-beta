// Copyright (C) 2026 The Noir Authors

import React, { useContext } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Button from 'stremio/components/Button';
import SearchHitContext from '../../SearchHitContext';
import styles from './Control.less';

type Props = {
    className?: string,
    rowId?: string,
    label: string,
    description?: string,
    checked: boolean,
    disabled?: boolean,
    tabIndex?: number,
    onClick?: () => void,
};

// On or off is a key of a tape deck: it stays down while it is on, and its lamp is lit.
const KeySwitch = ({ className, rowId, label, description, checked, ...props }: Props) => {
    const { t } = useTranslation();
    const hit = useContext(SearchHitContext) === rowId && rowId !== undefined;
    return (
        <Button
            {...props}
            className={classNames(className, styles['key'], { [styles['down']]: checked, [styles['worded']]: description, [styles['hit']]: hit })}
            role={'switch'}
            aria-checked={checked}
            aria-label={label}
            activateOnSpace={true}
            data-row={rowId}
        >
            <span className={styles['name']}>{label}</span>
            {description && <span className={styles['description']}>{description}</span>}
            <span className={styles['state']}>
                <span className={styles['lamp']} />
                {t(checked ? 'SETTINGS_ON' : 'SETTINGS_OFF')}
            </span>
        </Button>
    );
};

export default KeySwitch;
