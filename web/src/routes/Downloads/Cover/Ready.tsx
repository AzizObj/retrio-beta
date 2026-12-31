// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import Icon from '@stremio/stremio-icons/react';
import toPath from 'stremio/router/toPath';
import { formatSize } from 'stremio/common/format';
import Button from 'stremio/components/Button';
import type { Shown } from '../describe';
import useWords from '../useWords';
import Cover from './Cover';
import styles from './Cover.less';

type Props = {
    download: Shown,
    onRemove: (download: Shown) => void,
};

const Ready = ({ download, onRemove }: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { name, episode } = useWords(download);
    const { player, total, done } = download;
    const size = total || done;

    return (
        <article className={styles['ready']} aria-label={name}>
            <div className={styles['frame']} onClick={() => player !== null && navigate(toPath(player))}>
                <Cover download={download} name={name} />
                <div className={styles['keys']} onClick={(event) => event.stopPropagation()}>
                    <Button className={styles['play']} href={player ?? undefined} disabled={player === null} aria-label={`${t('DOWNLOADS_PLAY')}, ${name}`}>
                        <Icon className={styles['icon']} name={'play'} />
                        <span className={styles['play-label']}>{t('DOWNLOADS_PLAY')}</span>
                    </Button>
                    <Button className={styles['bin']} title={t('REMOVE_IT')} aria-label={`${t('REMOVE_IT')}, ${name}`} activateOnSpace={true} onClick={() => onRemove(download)}>
                        <Icon className={styles['icon']} name={'bin'} />
                    </Button>
                </div>
            </div>
            <span className={styles['name']} dir={'auto'} title={name}>{name}</span>
            <span className={styles['facts']}>
                <span className={styles['line']}>
                    {[episode, size > 0 ? formatSize(size) : null].filter(Boolean).map((fact) => <span key={fact} className={styles['fact']}>{fact}</span>)}
                </span>
            </span>
        </article>
    );
};

export default Ready;
