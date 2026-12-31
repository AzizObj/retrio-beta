// Copyright (C) 2026 The Noir Authors

import React, { useMemo } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { withoutOldPicture } from 'stremio/common/Films';
import { formatSize, formatSizes } from 'stremio/common/format';
import getTint from 'stremio/common/getTint';
import useCutText from 'stremio/common/useCutText';
import BigTape from 'stremio/components/BigTape';
import Button from 'stremio/components/Button';
import { getReels, type Shown } from '../describe';
import KeptPicture from '../KeptPicture';
import Percent from '../Percent';
import useWords from '../useWords';
import styles from './Recording.less';

type Props = {
    download: Shown,
    // The others that come down.
    children?: React.ReactNode,
    onPause: (id: string) => void,
    onResume: (id: string) => void,
    onRetry: (download: Shown) => void,
    onRemove: (download: Shown) => void,
};

const getAddress = ({ type, id, videoId }: Shown['film']) => {
    return `#/detail/${[type, id, ...(videoId !== null && videoId !== id ? [videoId] : [])].map(encodeURIComponent).join('/')}`;
};

// The film that comes down is recorded on a tape. The tape goes from one reel to the other with every whole percent.
const Recording = ({ download, children, onPause, onResume, onRetry, onRemove }: Props) => {
    const { t } = useTranslation();
    const { name, episode, progress } = useWords(download);
    const { id, state, film, percent, done, total, speed, reason, poster, background } = download;
    const nameRef = useCutText<HTMLHeadingElement>(name);
    const reels = useMemo(() => getReels(percent), [percent]);
    const failed = state === 'failed';
    const sizes = total > 0 ? formatSizes(done, total, t) : done > 0 ? formatSize(done) : null;

    return (
        <section className={classNames(styles['recording'], { [styles['failed']]: failed })} style={{ '--tint': getTint(id) } as React.CSSProperties} aria-label={name}>
            <div className={styles['scene']} aria-hidden={true}>
                <KeptPicture key={id} className={styles['background']} kept={background ?? poster} source={withoutOldPicture(film.background) ?? withoutOldPicture(film.poster)} />
                <div className={styles['shade']} />
            </div>
            <BigTape className={styles['tape']} reels={reels}>
                <div className={styles['label']}>
                    <div className={styles['stripes']} />
                    <div className={styles['writing']}>
                        <h2 ref={nameRef} className={styles['name']} dir={'auto'} title={name}>{name}</h2>
                        {episode !== null ? <p className={styles['episode']}>{episode}</p> : null}
                    </div>
                </div>
            </BigTape>
            <div className={styles['progress']}>
                {
                    failed ?
                        <React.Fragment>
                            <h3 className={styles['stopped']}>{percent > 0 ? t('DOWNLOADS_STOPPED_AT', { percent }) : t('DOWNLOADS_STOPPED')}</h3>
                            <p className={styles['reason']} role={'alert'}>{t(reason !== null ? `DOWNLOADS_FAILED_${reason.toUpperCase()}` : 'DOWNLOADS_STOPPED_TEXT')}</p>
                        </React.Fragment>
                        :
                        <React.Fragment>
                            <Percent className={styles['percent']} value={percent} />
                            {/* An empty line keeps the place of the time that is not known yet. */}
                            <p className={styles['time']}>{progress ?? '\u00a0'}</p>
                        </React.Fragment>
                }
                <div className={styles['bar']} style={{ '--done': `${percent}%` } as React.CSSProperties} role={'progressbar'} aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                    <div className={styles['track']}><div className={styles['fill']} /></div>
                    <div className={styles['handle-place']}><div className={styles['handle']} /></div>
                </div>
                <p className={styles['sizes']}>
                    {sizes !== null ? <span className={styles['size']}>{sizes}</span> : null}
                    {speed !== null ? <span className={styles['size']}>{t('DOWNLOADS_SPEED', { size: formatSize(speed) })}</span> : null}
                </p>
                <div className={styles['keys']}>
                    {
                        failed ?
                            <React.Fragment>
                                <Button className={classNames(styles['key'], styles['main'])} activateOnSpace={true} onClick={() => onRetry(download)}>{t('TRY_AGAIN')}</Button>
                                {reason === 'link' || reason === 'kind' ? <Button className={styles['key']} href={getAddress(film)}>{t('DOWNLOADS_OPEN_TITLE')}</Button> : null}
                            </React.Fragment>
                            :
                            <Button className={styles['key']} activateOnSpace={true} onClick={() => state === 'paused' ? onResume(id) : onPause(id)}>
                                <Icon className={styles['icon']} name={state === 'paused' ? 'play' : 'pause'} />
                                {t(state === 'paused' ? 'DOWNLOADS_RESUME' : 'DOWNLOADS_PAUSE')}
                            </Button>
                    }
                    <Button className={styles['key']} activateOnSpace={true} onClick={() => onRemove(download)}>
                        {!failed ? <Icon className={styles['icon']} name={'bin'} /> : null}
                        {t('REMOVE_IT')}
                    </Button>
                </div>
            </div>
            {children}
        </section>
    );
};

export default Recording;
