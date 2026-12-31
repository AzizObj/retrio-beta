// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import isPageCovered from 'stremio/common/closesFirst';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { Button } from 'stremio/components';
import TapeLine from 'stremio/components/TapeLine';
import { PAGE, drawTape } from './tape';
import styles from './FirstStart.less';

const TAPE = [drawTape(500)];
const STEPS = ['START_OPEN', 'START_COPY', 'START_RETURN'];

type Props = {
    take: (text: string) => boolean,
    paste: () => Promise<boolean>,
    onLater: () => void,
};

// How somebody with a service gets its add-on in here, without knowing what an add-on is.
const Guide = ({ take, paste, onLater }: Props) => {
    const { t } = useTranslation();
    const isActive = useRouteActive();
    const [isMissing, setIsMissing] = useState(false);
    const onPaste = async () => setIsMissing(!await paste());

    // The keys for it work everywhere on the page, there is no field to look for.
    useEffect(() => {
        if (!isActive) return;
        const onPasted = (event: ClipboardEvent) => {
            if (!isPageCovered()) setIsMissing(!take(event.clipboardData?.getData('text') ?? ''));
        };
        window.addEventListener('paste', onPasted);
        return () => window.removeEventListener('paste', onPasted);
    }, [isActive, take]);

    return (
        <div className={styles['scene']}>
            <TapeLine className={styles['tape']} viewBox={PAGE} paths={TAPE} />
            <div className={styles['head']}>
                <h1 className={styles['title']}>{t('START_LINK')}</h1>
                <p className={styles['text']}>{t('START_LINK_TEXT')}</p>
            </div>
            <ol className={styles['steps']}>
                {STEPS.map((step, index) => (
                    <li key={step} className={styles['step']}>
                        <span className={styles['number']} aria-hidden={true}>{index + 1}</span>
                        <span className={styles['name']}>{t(step)}</span>
                        <span className={styles['about']}>{t(`${step}_TEXT`)}</span>
                    </li>
                ))}
            </ol>
            <div className={styles['foot']}>
                <div className={styles['keys']}>
                    <Button className={styles['main']} activateOnSpace={true} onClick={onPaste} data-gamepad-first={''}>{t('START_PASTE')}</Button>
                    <Button className={styles['quiet']} activateOnSpace={true} onClick={onLater}>{t('START_LATER')}</Button>
                </div>
                <p className={isMissing ? styles['problem'] : styles['waiting']} role={'status'}>{t(isMissing ? 'START_NO_LINK' : 'START_WAITING')}</p>
            </div>
        </div>
    );
};

export default Guide;
