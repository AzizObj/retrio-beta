// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import styles from './SegmentedControl.less';

type Option = {
    value: string,
    label: string,
    icon?: string,
    count?: number,
};

type Props = {
    className?: string,
    options: Option[],
    value: string | null,
    ariaLabel: string,
    size?: 'medium' | 'large',
    stretch?: boolean,
    // The words are only for who points at an icon, or hears it.
    iconsOnly?: boolean,
    onSelect: (value: string) => void,
};

const SegmentedControl = ({ className, options, value, ariaLabel, size = 'medium', stretch = false, iconsOnly = false, onSelect }: Props) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const shownValueRef = useRef<string | null>(null);
    const [fade, setFade] = useState({ start: false, end: false });

    const onClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        const { value } = event.currentTarget.dataset;
        if (typeof value === 'string') {
            onSelect(value);
        }
    }, [onSelect]);

    const updateFade = useCallback(() => {
        const container = containerRef.current;
        if (!container) {
            return;
        }

        // Below zero where the page starts at the right.
        const scrolled = Math.abs(container.scrollLeft);
        const start = scrolled > 1;
        const end = scrolled + container.clientWidth < container.scrollWidth - 1;
        setFade((fade) => fade.start === start && fade.end === end ? fade : { start, end });
    }, []);

    // Brings the chosen one into view when the choice changes.
    useLayoutEffect(() => {
        const container = containerRef.current;
        const track = trackRef.current;
        const option = track?.querySelector<HTMLElement>('[aria-selected="true"]');
        const nextValue = option?.dataset.value ?? null;
        if (!container || !track || !option || shownValueRef.current === nextValue) {
            return;
        }

        container.scrollTo({
            left: track.offsetLeft + option.offsetLeft - (container.clientWidth - option.offsetWidth) / 2,
            behavior: shownValueRef.current === null ? 'auto' : 'smooth',
        });
        shownValueRef.current = nextValue;
    }, [options, value]);

    useLayoutEffect(() => {
        const container = containerRef.current;
        const track = trackRef.current;
        if (!container || !track) {
            return;
        }

        const observer = new ResizeObserver(updateFade);
        observer.observe(container);
        observer.observe(track);
        return () => observer.disconnect();
    }, [updateFade]);

    return (
        <div className={classNames(className, styles['segmented-control'], styles[size], { [styles['stretch']]: stretch, [styles['icons-only']]: iconsOnly, [styles['fade-start']]: fade.start, [styles['fade-end']]: fade.end })}>
            <div ref={containerRef} className={styles['scroller']} role={'tablist'} aria-label={ariaLabel} onScroll={updateFade}>
                <div ref={trackRef} className={styles['track']}>
                    {
                        options.map((option) => (
                            <Button
                                key={option.value}
                                className={classNames(styles['option'], { [styles['selected']]: option.value === value })}
                                role={'tab'}
                                aria-selected={option.value === value}
                                data-value={option.value}
                                title={option.label}
                                aria-label={iconsOnly ? option.label : undefined}
                                onClick={onClick}
                            >
                                {
                                    typeof option.icon === 'string' ?
                                        <Icon className={styles['icon']} name={option.icon} />
                                        :
                                        null
                                }
                                {iconsOnly ? null : <div className={styles['label']}>{option.label}</div>}
                                {
                                    typeof option.count === 'number' ?
                                        <div className={styles['count']}>{option.count}</div>
                                        :
                                        null
                                }
                            </Button>
                        ))
                    }
                </div>
            </div>
        </div>
    );
};

export default SegmentedControl;
