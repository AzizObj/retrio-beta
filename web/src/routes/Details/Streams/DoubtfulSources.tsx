// Copyright (C) 2026 The Noir Authors

import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { getInterfaceRect } from 'stremio/common/interfaceScale';
import Button from 'stremio/components/Button';
import styles from './DoubtfulSources.less';

type Props = {
    count: number,
    // The list changes its height.
    onChange?: (change: () => void) => void,
    children: React.ReactNode,
};

// The sources that can be another episode, behind one line at the end of the list. Some of them only do not say what they are,
// so whoever finds nothing else can still look.
const DoubtfulSources = ({ count, onChange = (change) => change(), children }: Props) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const lineRef = useRef<HTMLDivElement>(null);

    // What opens is under the line, and the line is at the end of the list. In a list that is as high as the window has room for,
    // it goes up to the top, with its sources under it. On a narrow window the whole page scrolls, and nothing moves by itself.
    useLayoutEffect(() => {
        const line = lineRef.current;
        const list = line?.parentElement;
        if (!open || !line || !list || list.scrollHeight <= list.clientHeight) return;
        list.scrollTo({ top: list.scrollTop + getInterfaceRect(line).top - getInterfaceRect(list).top, behavior: 'smooth' });
    }, [open]);

    if (count === 0) {
        return null;
    }

    return (
        <React.Fragment>
            <Button ref={lineRef} className={styles['doubtful']} aria-expanded={open} onClick={() => onChange(() => setOpen(!open))}>
                <div className={styles['label']}>{t('DETAILS_DOUBTFUL_COUNT', { count })}</div>
                <Icon className={styles['arrow']} name={'chevron-down'} />
            </Button>
            {open ? children : null}
        </React.Fragment>
    );
};

export default DoubtfulSources;
