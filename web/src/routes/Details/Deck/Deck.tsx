// Copyright (C) 2026 The Noir Authors

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import ModalDialog from 'stremio/components/ModalDialog';
import SharePrompt from 'stremio/components/SharePrompt';
import Tape from 'stremio/components/Tape';
import { useName } from 'stremio/common/Films';
import { formatDate, formatRuntime, getEpisodeName, parseDate } from 'stremio/common/format';
import useMetaLinks from 'stremio/common/useMetaLinks';
import { getPercent, type Place } from 'stremio/common/WatchProgress';
import { formatShortTime } from 'stremio/routes/Player/ControlBar/SeekBar/formatTime';
import type { PrimaryAction } from '../Actions';
import type { GroupsProps } from '../Actions/Groups';
import DeckKeys from './DeckKeys';
import useDeckKeys from './useDeckKeys';
import styles from './Deck.less';

type Props = GroupsProps & {
    metaItem: MetaItemMetaDetails | null,
    // Nothing is known of the title and nothing more will come, but it can be played.
    isUnknown?: boolean,
    // Null on the page of a film.
    video: Video | null,
    place: Pick<Place, 'time' | 'duration'>,
    // Null when there is nothing to play.
    primary: PrimaryAction | null,
    // The source that plays, the way to the others, and the way to keep it.
    children: React.ReactNode | null,
};

// The bar of a title: the key that plays, what it plays and from where, and everything else a person does with it.
const Deck = ({ metaItem, isUnknown = false, video, place, primary, children, ...toggles }: Props) => {
    const { t, i18n } = useTranslation();
    const { share } = useMetaLinks(metaItem?.links);
    const shareUrl = share?.href ?? null;
    const [shareOpen, setShareOpen] = useState(false);
    const keys = useDeckKeys({
        ...toggles,
        trailerHref: metaItem?.trailerStreams[0]?.deepLinks.player ?? null,
        onShare: shareUrl !== null ? () => setShareOpen(true) : null,
    });

    const ownName = useName(metaItem);
    const isStarted = place.time > 0 && place.duration > 0;
    const released = parseDate(video !== null ? video.released : metaItem?.released);
    const isReleased = released === null || released.getTime() <= Date.now();
    const cannotPlay = primary === null || primary.disabled === true;

    const getName = () => {
        if (metaItem === null) return isUnknown ? t(primary === null ? 'NO_STREAM' : 'CTX_PLAY') : null;
        // On the page of a series without episodes, nobody looked for a source.
        if (primary === null) return children === null ? ownName : t('NO_STREAM');
        if (video !== null) return getEpisodeName(video, t);
        // On the page with all the episodes, the key says which one it goes on with.
        if (metaItem.videos.length > 1 && !primary.disabled) return primary.label;
        return isStarted ? t('LIBRARY_RESUME') : ownName;
    };

    const name = getName();
    const episode = typeof video?.season === 'number' && typeof video.episode === 'number' ?
        t('DETAILS_SEASON_EPISODE', { season: video.season, episode: video.episode })
        :
        null;
    const action = primary !== null && !cannotPlay ? {
        href: primary.href ?? undefined,
        target: primary.target,
        download: primary.download,
        onClick: primary.onClick,
    } : {};

    return (
        <section className={styles['deck']} aria-label={ownName}>
            <Button
                className={classNames(styles['play'], { 'disabled': cannotPlay })}
                aria-label={[primary?.label, primary?.sublabel].filter(Boolean).join(', ') || t('CTX_PLAY')}
                disabled={cannotPlay}
                {...action}
            >
                <Icon className={styles['icon']} name={primary?.icon ?? 'play'} />
            </Button>
            <div className={styles['now']}>
                <div className={styles['what']}>
                    {name !== null ? <div className={styles['name']} dir={'auto'} title={name}>{name}</div> : <div className={styles['name-block']} />}
                    {isStarted && episode !== null ? <div className={styles['episode']}>{episode}</div> : null}
                </div>
                {
                    isStarted ?
                        // Anywhere on the tape does the same as the key: it goes on from where the person stopped.
                        <Button className={styles['run']} tabIndex={-1} disabled={cannotPlay} {...action}>
                            <div className={styles['time']}>{formatShortTime(place.time)}</div>
                            <Tape className={styles['tape']} progress={getPercent(place) / 100} handle={true} />
                            <div className={classNames(styles['time'], styles['end'])}>
                                {`-${formatShortTime(Math.max(0, place.duration - place.time))}`}
                            </div>
                        </Button>
                        :
                        // Nothing ran yet, so there is no tape to show. It says how long it is, or when it comes.
                        <div className={styles['about']}>
                            {episode !== null ? <span>{episode}</span> : null}
                            <span>{isReleased ? formatRuntime(metaItem?.runtime, t) : formatDate(released, i18n.language)}</span>
                        </div>
                }
            </div>
            {metaItem !== null ? <DeckKeys className={styles['keys']} keys={keys} /> : null}
            {children !== null ? <div className={styles['slots']}>{children}</div> : null}
            {
                shareOpen && shareUrl !== null ?
                    <ModalDialog title={t('CTX_SHARE')} onCloseRequest={() => setShareOpen(false)}>
                        <SharePrompt className={styles['share-prompt']} url={shareUrl} />
                    </ModalDialog>
                    :
                    null
            }
        </section>
    );
};

export default Deck;
