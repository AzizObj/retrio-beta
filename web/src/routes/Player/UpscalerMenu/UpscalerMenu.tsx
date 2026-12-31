// Copyright (C) 2026 The Noir Authors

import React, { forwardRef, KeyboardEvent, memo, MouseEvent, PointerEvent, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import { type Mode, MODES } from 'stremio/common/AnimeUpscaler';
import type { UpscalerState } from '../useUpscaler';
import styles from './UpscalerMenu.less';

type Props = {
    className?: string,
    mode: Mode,
    state: UpscalerState | null,
    animation: boolean,
    onChoose: (mode: Mode) => void,
    onCompare: (on: boolean) => void,
};

const getStatus = (mode: Mode, state: UpscalerState | null, animation: boolean): string | null => {
    if (mode === 'off') return animation ? 'UPSCALER_EVERY_ANIME' : 'UPSCALER_THIS_VIDEO';

    switch (state?.status) {
        case 'preparing': return 'UPSCALER_PREPARING';
        case 'fits': return 'UPSCALER_FITS';
        case 'slow': return 'UPSCALER_SLOW';
        case 'failed': return 'UPSCALER_FAILED';
        case 'active':
            if (state.lighter) return 'UPSCALER_LIGHTER';
            return (state.to ?? 0) > (state.from ?? 0) ? 'UPSCALER_ACTIVE' : 'UPSCALER_RESTORING';
        default: return null;
    }
};

const UpscalerMenu = memo(forwardRef<HTMLDivElement, Props>(({ className, mode, state, animation, onChoose, onCompare }, ref) => {
    const { t } = useTranslation();
    const [comparing, setComparing] = useState(false);
    const status = getStatus(mode, state, animation);
    const comparable = state?.status === 'active';

    const onMouseDown = useCallback((event: MouseEvent) => {
        // @ts-expect-error: Property 'upscalerMenuClosePrevented' does not exist on type 'MouseEvent'.
        event.nativeEvent.upscalerMenuClosePrevented = true;
    }, []);

    const onOptionClick = useCallback(({ currentTarget }: MouseEvent) => {
        onChoose(currentTarget.getAttribute('data-mode') as Mode);
    }, [onChoose]);

    const onPointerDown = useCallback((event: PointerEvent) => {
        if (event.button !== 0) return;
        // The button also gets the release when the pointer has left it.
        event.currentTarget.setPointerCapture(event.pointerId);
        setComparing(true);
    }, []);

    const onKeyDown = useCallback((event: KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        setComparing(true);
    }, []);

    const onRelease = useCallback(() => setComparing(false), []);

    useEffect(() => {
        if (!comparing || !comparable) return;

        onCompare(true);
        return () => {
            onCompare(false);
            // The button can disappear while it is held, and then nothing tells about the release.
            setComparing(false);
        };
    }, [comparing, comparable, onCompare]);

    return (
        <div ref={ref} className={classNames(className, styles['upscaler-menu'])} onMouseDown={onMouseDown}>
            <h2>{t('FILM_SHARPER')}</h2>
            <div className={styles['sample']} dir={'ltr'}>
                <span>{t('FILM_BEFORE')}<b>{t('FILM_AFTER')}</b></span>
            </div>
            <div className={styles['list']}>
                {
                    MODES.map((id) => (
                        <Button
                            key={id}
                            className={styles['option']}
                            title={id === 'off' ? undefined : t(`UPSCALER_${id.toUpperCase()}_HINT`)}
                            data-mode={id}
                            aria-pressed={id === mode}
                            onClick={onOptionClick}
                        >
                            {t(id === 'bold' ? 'FILM_BOLD' : `UPSCALER_${id.toUpperCase()}`)}
                        </Button>
                    ))
                }
            </div>
            {
                (status !== null || comparable) &&
                    <div className={styles['footer']}>
                        {status !== null && <div className={styles['status']} role={'status'} dir={'auto'}>{t(status, { from: state?.from, to: state?.to })}</div>}
                        {
                            comparable &&
                                <button
                                    type={'button'}
                                    className={styles['compare']}
                                    aria-pressed={comparing}
                                    onPointerDown={onPointerDown}
                                    onPointerUp={onRelease}
                                    onPointerCancel={onRelease}
                                    onLostPointerCapture={onRelease}
                                    onKeyDown={onKeyDown}
                                    onKeyUp={onRelease}
                                    onBlur={onRelease}
                                >
                                    <Icon name={'eye'} />
                                    {t(comparing ? 'UPSCALER_ORIGINAL' : 'UPSCALER_COMPARE')}
                                </button>
                        }
                    </div>
            }
        </div>
    );
}));

UpscalerMenu.displayName = 'UpscalerMenu';

export default UpscalerMenu;
