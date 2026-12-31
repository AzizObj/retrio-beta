// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import useSearchHit from '../useSearchHit';
import styles from './Row.less';

type Props = {
    className?: string,
    rowId?: string,
    label?: string,
    description?: string,
    icon?: string,
    variant?: 'end',
    stackOnPhone?: boolean,
    children?: React.ReactNode,
};

const Row = ({ className, rowId, label, description, icon, variant, stackOnPhone, children }: Props) => {
    const { hit, place } = useSearchHit(rowId);

    return (
        <div
            className={classNames(className, styles['row'], variant && styles[variant], { [styles['stack']]: stackOnPhone, [styles['hit']]: hit })}
            {...place}
        >
            {
                label &&
                    <div className={styles['heading']}>
                        {
                            icon &&
                                <Icon className={styles['icon']} name={icon} />
                        }
                        <div className={styles['text']}>
                            <div className={styles['label']}>
                                {label}
                            </div>
                            {
                                description &&
                                    <p className={styles['description']}>{description}</p>
                            }
                        </div>
                    </div>
            }
            <div className={styles['control']}>
                {children}
            </div>
        </div>
    );
};

export default Row;
