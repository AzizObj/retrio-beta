// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useMemo, useState, forwardRef, memo } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { formatEpisode, formatRuntime, formatSeasons, getEpisodeName } from 'stremio/common/format';
import { useNameplate, useText } from 'stremio/common/Films';
import { Button, MetaPreview } from 'stremio/components';
import Logo from 'stremio/components/Logo';
import Episodes from './Episodes';
import Schedule from './Schedule';
import styles from './SideDrawer.less';

type Props = {
    className?: string;
    seriesInfo: SeriesInfo | null;
    metaItem: MetaItem;
    closeSideDrawer: () => void;
    selected: string | undefined;
    // How long the video that is on is, in milliseconds.
    duration: number | null;
    isEpg: boolean;
};

const MINUTE = 60 * 1000;

const SideDrawer = memo(forwardRef<HTMLDivElement, Props>(({ seriesInfo, className, closeSideDrawer, selected, duration, isEpg, metaItem }: Props, ref) => {
    const { t } = useTranslation();
    const ofShow = !isEpg && seriesInfo !== null;
    // What the show is, in the place of its episodes. It opens here, so the episode that is on goes on.
    const [showsInfo, setShowsInfo] = useState(false);
    const toggleInfo = useCallback(() => setShowsInfo((shown) => !shown), []);
    const readsInfo = !isEpg && (!ofShow || showsInfo);
    const listsEpisodes = ofShow && !showsInfo;
    // The show has one length for all its episodes, so it is only for the time before the video is open.
    const length = formatRuntime(duration !== null && duration >= MINUTE ? `${Math.round(duration / MINUTE)} min` : metaItem.runtime, t);
    const { name, logo } = useNameplate(metaItem);
    const text = useText(metaItem);
    const playing = useMemo(() => metaItem.videos.find(({ id }) => id === selected) ?? null, [metaItem.videos, selected]);

    const onMouseDown = (event: React.MouseEvent) => {
        event.stopPropagation();
    };

    return (
        <div ref={ref} className={classNames(styles['side-drawer'], className)} onMouseDown={onMouseDown}>
            <h2>
                {
                    listsEpisodes ?
                        <Logo className={styles['show']} logo={logo} name={name} onDark={true} />
                        :
                        t(isEpg ? 'LIVE_TV_SCHEDULE' : 'LIBRARY_DETAILS')
                }
                <div className={styles['ways']}>
                    {
                        ofShow ?
                            // One button for both ways, so the keys stay on it.
                            <Button className={styles['info-button']} role={'button'} title={t(showsInfo ? 'UI_PLAYER_EPISODES' : 'PLAYER_SHOW_INFO')} onClick={toggleInfo}>
                                {showsInfo ? <Icon className={styles['icon']} name={'chevron-back'} /> : null}
                                {t(showsInfo ? 'UI_PLAYER_EPISODES' : 'PLAYER_SHOW_INFO')}
                                {showsInfo ? null : <Icon className={styles['icon']} name={'chevron-forward'} />}
                            </Button>
                            :
                            null
                    }
                    <Button className={styles['close-button']} role={'button'} title={t('BUTTON_CLOSE')} onClick={closeSideDrawer}>
                        <Icon className={styles['icon']} name={'close'} />
                    </Button>
                </div>
            </h2>
            {
                isEpg ?
                    <div className={styles['rows']}>
                        <Schedule metaItem={metaItem} />
                    </div>
                    :
                    seriesInfo !== null ?
                        // Only out of sight, so the season and the place in the list are still there on the way back.
                        <div className={styles['list']} hidden={showsInfo}>
                            {
                                playing !== null ?
                                    <div className={styles['heading']}>
                                        <small>{[formatEpisode(playing, t), length].filter(Boolean).join(' · ')}</small>
                                        <strong dir={'auto'}>{getEpisodeName(playing, t)}</strong>
                                    </div>
                                    :
                                    null
                            }
                            <Episodes titleId={metaItem.id} videos={metaItem.videos} season={seriesInfo.season} selected={selected} />
                        </div>
                        :
                        null
            }
            {
                readsInfo ?
                    <div className={styles['rows']}>
                        <MetaPreview
                            className={styles['info']}
                            name={name}
                            type={metaItem.type}
                            logo={logo}
                            runtime={metaItem.runtime}
                            length={ofShow ? formatSeasons(metaItem.videos, t) : null}
                            releaseInfo={metaItem.releaseInfo}
                            released={metaItem.released}
                            description={text}
                            links={metaItem.links}
                            plainLinks={true}
                        />
                    </div>
                    :
                    null
            }
        </div>
    );
}));

export default SideDrawer;
