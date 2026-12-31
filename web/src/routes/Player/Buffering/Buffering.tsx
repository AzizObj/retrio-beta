import React, { forwardRef } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Logo from 'stremio/components/Logo';
import { inOnePiece } from 'stremio/common/format';
import styles from './Buffering.less';

type Statistics = {
    peers: number,
    speed: number,
    downloaded: number | null,
};

type Props = {
    className: string,
    logo?: string | null,
    name?: string | null,
    title?: string | null,
    progress: number,
    starting?: boolean,
    statistics?: Statistics | null,
};

const Buffering = forwardRef<HTMLDivElement, Props>(({ className, logo, name, title, progress, statistics }, ref) => {
    const { t } = useTranslation();

    const known = progress > 0 && progress < 100;
    return (
        <div ref={ref} className={classNames(className, styles['starting'])} role={'status'} aria-label={t('LOADING')}>
            <div className={styles['card']}>
                {name && <Logo className={styles['card-logo']} logo={logo ?? null} name={name} onDark={true} />}
                {title && title !== name && <div className={styles['card-title']} dir={'auto'}>{title}</div>}
                <div className={styles['line']}>
                    <div className={styles['line-value']} style={{ transform: `scaleX(${known ? progress / 100 : 0})` }} />
                </div>
                {statistics && <div className={styles['details']}>
                    {`${statistics.peers} ${t('PLAYER_PEERS')}  ·  ${statistics.speed} ${t('MB_S')}${statistics.downloaded !== null ? `  ·  ${inOnePiece(`${statistics.downloaded} MB`)}` : ''}`}
                </div>}
            </div>
        </div>
    );
});

export default Buffering;
