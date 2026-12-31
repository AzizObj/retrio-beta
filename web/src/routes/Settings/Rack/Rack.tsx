// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import type { SettingsGroup } from '../useSettingsPages';
import Spine from './Spine';
import styles from './Rack.less';

type Props = {
    className?: string,
    groups: SettingsGroup[],
    // What each section is set to now, in the small windows only.
    summaries?: Record<string, string | null>,
    selected: string | null,
    onOpen: (event: React.MouseEvent<HTMLDivElement>) => void,
};

const Rack = ({ className, groups, summaries, selected, onOpen }: Props) => {
    const { t } = useTranslation();
    const rackRef = useRef<HTMLElement>(null);
    const lastRef = useRef<string | null>(null);
    const last = lastRef.current;

    useEffect(() => {
        lastRef.current = selected;
        rackRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    }, [selected]);

    return (
        <nav ref={rackRef} className={classNames(className, styles['rack-container'])} aria-label={t('SETTINGS')}>
            <div className={styles['rack']}>
                {
                    groups.map(({ id, label, pages }) => (
                        <div key={id} className={styles['group']} role={'group'} aria-label={label}>
                            {
                                pages.map((page) => (
                                    <Spine
                                        key={page.id}
                                        page={page}
                                        summary={summaries?.[page.id]}
                                        isOpen={page.id === selected}
                                        wasOpen={page.id === last && last !== selected}
                                        onClick={onOpen}
                                    />
                                ))
                            }
                        </div>
                    ))
                }
            </div>
        </nav>
    );
};

export default Rack;
