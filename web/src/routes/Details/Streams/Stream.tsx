// Copyright (C) 2017-2026 Smart code 203358507

import React, { memo, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import Image from 'stremio/components/Image';
import Popup from 'stremio/components/Popup';
import ProgressBar from 'stremio/components/ProgressBar';
import useToast from 'stremio/common/Toast/useToast';
import { useDownloadFilm, type DownloadedFilm } from 'stremio/common/Downloads';
import ensureVideoDownloadUrl from 'stremio/common/ensureVideoDownloadUrl';
import getOpenAddress from 'stremio/common/getOpenAddress';
import { usePlatform } from 'stremio/common/Platform';
import useRowMenu from 'stremio/common/useRowMenu';
import isRule from './isRule';
import useStreamPlay from './useStreamPlay';
import styles from './Stream.less';

type Props = {
    className?: string,
    stream: Stream,
    playerType: Settings['playerType'],
    streamingServer: StreamingServer,
    addonName: string,
    addonUrl?: string,
    videoId?: string | null,
    videoReleased?: string | null,
    canMarkWatched?: boolean,
    // What a download of it is remembered by.
    film?: DownloadedFilm | null,
    card?: boolean,
    // What the person has to know before they take it.
    note?: string | null,
    // Stands in for everything in the row.
    content?: React.ReactNode,
    onPlay?: (stream: Stream) => void,
};

type LabelProps = React.ComponentProps<typeof Button> & {
    ref: React.Ref<HTMLDivElement>,
};

type CopyKind = 'streaming' | 'magnet' | 'download';

const COPY_MESSAGES: Record<CopyKind, { success: string, error: string }> = {
    streaming: { success: 'PLAYER_COPY_STREAM_SUCCESS', error: 'PLAYER_COPY_STREAM_ERROR' },
    magnet: { success: 'PLAYER_COPY_MAGNET_LINK_SUCCESS', error: 'PLAYER_COPY_MAGNET_LINK_ERROR' },
    download: { success: 'PLAYER_COPY_DOWNLOAD_LINK_SUCCESS', error: 'PLAYER_COPY_DOWNLOAD_LINK_ERROR' },
};

// The cinematic page shows a thin real line in place of one that is drawn with characters.
const renderDescription = (description: string) => description.split('\n').map((line, index) => (
    <div key={index} className={classNames(styles['line'], { [styles['rule']]: isRule(line) })}>{line || ' '}</div>
));

const renderThumbnailFallback = () => <Icon className={styles['thumbnail-fallback']} name={'ic_broken_link'} />;

const Stream = ({ className, stream, playerType, streamingServer, addonName, addonUrl, videoId, videoReleased, canMarkWatched, film, card, note, content, onPlay }: Props) => {
    const { t } = useTranslation();
    const toast = useToast();
    const { shell } = usePlatform();
    const { open, closeMenu, labelProps, menuProps } = useRowMenu();
    const { href, target, download, external, play } = useStreamPlay(stream, playerType, { videoId, videoReleased, canMarkWatched, onPlay });
    const externalPlayer = stream.deepLinks?.externalPlayer;
    const name = stream.name || addonName;
    const lastUsed = stream.lastUsed === true;
    const progress = typeof stream.progress === 'number' && stream.progress > 0 ? stream.progress : null;
    const thumbnail = typeof stream.thumbnail === 'string' && stream.thumbnail.length > 0 ? stream.thumbnail : null;
    const downloadLink = useMemo(() => {
        return ensureVideoDownloadUrl(externalPlayer?.download, [
            streamingServer.baseUrl,
            streamingServer.remoteUrl,
            streamingServer.selected?.transportUrl,
        ]);
    }, [externalPlayer?.download, streamingServer.baseUrl, streamingServer.remoteUrl, streamingServer.selected?.transportUrl]);

    const onClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        if (!(event.nativeEvent as Event & { togglePopupPrevented?: boolean }).togglePopupPrevented) {
            play();
        }
    }, [play]);

    const onMenuPlay = useCallback(() => {
        closeMenu();
        play();
    }, [closeMenu, play]);

    const onCopy = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        event.preventDefault();
        closeMenu();
        const kind = event.currentTarget.dataset.link as CopyKind;
        const link = kind === 'download' ? downloadLink : externalPlayer?.[kind];
        if (!link) {
            return;
        }

        getOpenAddress(shell, link)
            .then((address) => navigator.clipboard.writeText(address))
            .then(() => {
                toast.show({ type: 'success', title: t(COPY_MESSAGES[kind].success), timeout: 4000 });
            })
            .catch(() => {
                toast.show({ type: 'error', title: t(COPY_MESSAGES[kind].error), timeout: 4000 });
            });
    }, [shell, externalPlayer, downloadLink, closeMenu, toast, t]);

    const downloadFilm = useDownloadFilm({ stream, film, addon: addonUrl });
    const onDownload = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        event.preventDefault();
        closeMenu();
        downloadFilm?.();
    }, [downloadFilm, closeMenu]);

    const renderLabel = useCallback(({ className: labelClassName, children, ref, ...props }: LabelProps) => (
        <Button
            {...props}
            ref={ref}
            className={classNames(labelClassName, styles['stream'], { [styles['last-used']]: lastUsed, [styles['card']]: card })}
            title={addonName}
            href={href ?? undefined}
            target={target}
            download={download}
            data-last-used={lastUsed ? '' : undefined}
            onClick={onClick}
        >
            {
                content ??
                    <React.Fragment>
                        <div className={styles['info']}>
                            <div className={styles['heading']}>
                                {
                                    thumbnail !== null ?
                                        <div className={styles['thumbnail-container']} title={name}>
                                            <Image
                                                className={styles['thumbnail']}
                                                src={thumbnail}
                                                alt={' '}
                                                renderFallback={renderThumbnailFallback}
                                            />
                                        </div>
                                        :
                                        <div className={styles['name']} title={name}>{name}</div>
                                }
                                {
                                    lastUsed ?
                                        <div className={styles['flag']}>{t('DETAILS_LAST_USED', { defaultValue: 'Last used' })}</div>
                                        :
                                        null
                                }
                            </div>
                            {
                                stream.description ?
                                    <div className={styles['description']} title={stream.description}>{renderDescription(stream.description)}</div>
                                    :
                                    null
                            }
                            {note ? <div className={styles['note']}>{note}</div> : null}
                            {
                                progress !== null ?
                                    <ProgressBar className={styles['progress']} value={progress} />
                                    :
                                    null
                            }
                        </div>
                        <div className={styles['play']} aria-hidden={'true'}>
                            <Icon className={styles['icon']} name={external ? 'open-in-browser' : 'play'} />
                        </div>
                    </React.Fragment>
            }
            {children}
        </Button>
    ), [lastUsed, card, note, content, addonName, href, target, download, onClick, thumbnail, name, stream.description, progress, external, t]);

    const renderMenu = useCallback(() => (
        <div className={styles['menu']} {...menuProps}>
            {
                stream.description ?
                    <div className={styles['menu-title']} dir={'auto'}>{stream.description}</div>
                    :
                    null
            }
            <Button
                className={styles['menu-option']}
                title={t('CTX_PLAY')}
                href={href ?? undefined}
                target={target}
                download={download}
                onClick={onMenuPlay}
            >
                <Icon className={styles['menu-icon']} name={'play'} />
                <div className={styles['menu-label']}>{t('CTX_PLAY')}</div>
            </Button>
            {
                externalPlayer?.streaming ?
                    <Button className={styles['menu-option']} title={t('CTX_COPY_STREAM_LINK')} data-link={'streaming'} onClick={onCopy}>
                        <Icon className={styles['menu-icon']} name={'link'} />
                        <div className={styles['menu-label']}>{t('CTX_COPY_STREAM_LINK')}</div>
                    </Button>
                    :
                    null
            }
            {
                externalPlayer?.magnet ?
                    <Button className={styles['menu-option']} title={t('CTX_COPY_MAGNET_LINK')} data-link={'magnet'} onClick={onCopy}>
                        <Icon className={styles['menu-icon']} name={'magnet-link'} />
                        <div className={styles['menu-label']}>{t('CTX_COPY_MAGNET_LINK')}</div>
                    </Button>
                    :
                    null
            }
            {
                !card && downloadFilm !== null ?
                    <Button className={styles['menu-option']} title={t('CTX_DOWNLOAD_VIDEO')} onClick={onDownload}>
                        <Icon className={styles['menu-icon']} name={'download'} />
                        <div className={styles['menu-label']}>{t('CTX_DOWNLOAD_VIDEO')}</div>
                    </Button>
                    :
                    null
            }
            {
                downloadLink ?
                    <Button className={styles['menu-option']} title={t('CTX_COPY_VIDEO_DOWNLOAD_LINK')} data-link={'download'} onClick={onCopy}>
                        <Icon className={styles['menu-icon']} name={'link'} />
                        <div className={styles['menu-label']}>{t('CTX_COPY_VIDEO_DOWNLOAD_LINK')}</div>
                    </Button>
                    :
                    null
            }
        </div>
    ), [menuProps, stream.description, href, target, download, onMenuPlay, externalPlayer, onCopy, card, downloadFilm, downloadLink, onDownload, t]);

    return (
        <Popup
            {...labelProps}
            className={className}
            open={open}
            portal={true}
            onCloseRequest={closeMenu}
            renderLabel={renderLabel}
            renderMenu={renderMenu}
        />
    );
};

export default memo(Stream);
