// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import Button from 'stremio/components/Button';
import type { AutoSyncMenuProps } from '../../useSubtitles.types';
import styles from './AutoSync.less';

// Every state has its own words, so what stands under the button is never about another one.
const HINTS: Record<AutoSyncMenuProps['state'], string> = {
    'idle': 'FILM_SYNC_HINT',
    'preparing': 'FILM_SYNC_GOES_ON',
    'syncing': 'FILM_SYNC_GOES_ON',
    'synced': 'FILM_SYNCED',
    'error': 'SUBTITLE_SYNC_FAILED',
    'in-sync': 'FILM_MATCH',
    'inside': 'FILM_INSIDE',
    'no-match': 'FILM_MISMATCH',
    'unsure': 'FILM_SYNC_UNSURE',
};

const AutoSync = ({ state, progress, enabled, onClick }: AutoSyncMenuProps) => {
    const { t } = useTranslation();
    const label = state === 'syncing' ? progress === null ? t('FILM_STOP') : t('FILM_STOP') + ' ' + progress + '%' :
        state === 'synced' ? t('FILM_UNDO') : state === 'error' ? t('TRY_AGAIN') :
            state === 'preparing' ? t('FILM_PREPARING') : t('FILM_SYNC');

    return (
        <div className={styles['card']}>
            <img src={require('../../art/moment-auto-sync.svg')} alt={''} />
            <Button
                data-sync-action
                className={styles['sync']}
                disabled={!enabled}
                aria-disabled={!enabled}
                tabIndex={enabled ? 0 : -1}
                onClick={enabled ? onClick : undefined}
            >
                {label}
            </Button>
            <p>{t(HINTS[state])}</p>
        </div>
    );
};

export default React.memo(AutoSync);
