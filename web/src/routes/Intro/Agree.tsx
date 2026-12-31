// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import styles from './Intro.less';

type Props = {
    label: string,
    checked: boolean,
    // Where it can be read.
    link?: { label: string, href: string },
    onToggle: () => void,
};

const Agree = ({ label, checked, link, onToggle }: Props) => (
    <div className={styles['agreement']}>
        <Button className={styles['agree']} role={'checkbox'} aria-checked={checked} activateOnSpace={true} onClick={onToggle}>
            <span className={classNames(styles['box'], { [styles['checked']]: checked })}>
                {checked ? <Icon className={styles['icon']} name={'checkmark'} /> : null}
            </span>
            {label}
        </Button>
        {link ? <Button className={styles['link']} href={link.href} target={'_blank'}>{link.label}</Button> : null}
    </div>
);

export default Agree;
