// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ContextMenu } from 'stremio/components';
import { languages, useToast } from 'stremio/common';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import type { SubtitleTrack } from '../../useSubtitles.types';
import type { Described } from '../splitBest';
import styles from './SubtitleVariant.less';

type Props = {
    subtitle: Described,
    // Its place among the best ones.
    number?: number,
    selected: boolean,
    onSelect: (track: SubtitleTrack) => void,
};

const hasValidLabel = (label?: string | null): label is string => typeof label === 'string' && label.length > 0 && !label.startsWith('http');
const ASS_BADGE = 'ASS';
const HEARING_BADGE = 'SDH';

const SubtitleVariant = ({ subtitle: { track, title, isInside, name, release, hearing }, number, selected, onSelect }: Props) => {
    const { t } = useTranslation();
    const toast = useToast();
    const buttonRef = useRef<HTMLElement>(null);
    const triggers = useMemo(() => [buttonRef], []);

    const downloadUrl = track.fallbackUrl || track.url;
    // What is known about it, and under that its name for who wants it. With nothing known the name is enough.
    const origin = t(track.origin ?? '');
    const ownName = release ?? (origin || languages.label(track.lang));
    const variantLabel = title !== null ? t(title) : ownName;
    const variantNote = title === null ? null : isInside ? [t('FILM_SUB_INSIDE'), release].filter(Boolean).join(' · ') : ownName;
    const downloadFileName = hasValidLabel(track.label) ? track.label : `subtitle-${track.lang || 'unknown'}`;
    const canCopyUrl = typeof downloadUrl === 'string' && !downloadUrl.startsWith('blob:');
    const hoverTitle = name === null ? variantLabel : `${name}\n${origin}`;

    const onSelectClick = useCallback(() => {
        onSelect(track);
    }, [onSelect, track]);

    const copyToClipboard = useCallback((value: string, successKey: string, errorKey: string) => {
        navigator.clipboard.writeText(value)
            .then(() => toast.show({ type: 'success', title: t(successKey), timeout: 4000 }))
            .catch(() => toast.show({ type: 'error', title: t(errorKey), timeout: 4000 }));
    }, [toast, t]);

    const onCopyUrlClick = useCallback(() => {
        if (downloadUrl) {
            copyToClipboard(downloadUrl, 'PLAYER_COPY_SUBTITLE_URL_SUCCESS', 'PLAYER_COPY_SUBTITLE_URL_ERROR');
        }
    }, [downloadUrl, copyToClipboard]);

    const onCopyIdClick = useCallback(() => {
        if (track.addonSubtitleId) {
            copyToClipboard(track.addonSubtitleId, 'PLAYER_COPY_SUBTITLE_ID_SUCCESS', 'PLAYER_COPY_SUBTITLE_ID_ERROR');
        }
    }, [track.addonSubtitleId, copyToClipboard]);

    return (
        <Button
            ref={buttonRef}
            title={hoverTitle}
            aria-pressed={selected}
            onClick={onSelectClick}
            className={classNames(styles['variant-option'], { 'selected': selected, [styles['only-name']]: title === null })}
        >
            {number !== undefined && <div className={styles['number']}>{number}</div>}
            <div className={styles['info']}>
                <div className={styles['variant-title']}>
                    <div className={styles['variant-label']} dir={'auto'}>{variantLabel}</div>
                    {hearing && <div className={styles['badge']}>{HEARING_BADGE}</div>}
                    {track.ass && <div className={styles['badge']}>{ASS_BADGE}</div>}
                </div>
                {variantNote !== null && <div className={styles['variant-note']} dir={'auto'}>{variantNote}</div>}
            </div>
            {selected ? <div className={styles['icon']} /> : null}
            {!track.embedded &&
                <ContextMenu on={triggers} autoClose={true} lock={'bottom'}>
                    {downloadUrl ?
                        <Button
                            className={styles['context-menu-option']}
                            title={t('CTX_DOWNLOAD_SUBTITLE')}
                            href={downloadUrl}
                            target={'_blank'}
                            download={downloadFileName}
                        >
                            <Icon className={styles['menu-icon']} name={'download'} />
                            <div className={styles['context-menu-option-label']}>
                                {t('CTX_DOWNLOAD_SUBTITLE')}
                            </div>
                        </Button>
                        :
                        null
                    }
                    {canCopyUrl ?
                        <Button
                            className={styles['context-menu-option']}
                            title={t('CTX_COPY_SUBTITLE_URL')}
                            onClick={onCopyUrlClick}
                        >
                            <Icon className={styles['menu-icon']} name={'link'} />
                            <div className={styles['context-menu-option-label']}>
                                {t('CTX_COPY_SUBTITLE_URL')}
                            </div>
                        </Button>
                        :
                        null
                    }
                    {track.addonSubtitleId ?
                        <Button
                            className={styles['context-menu-option']}
                            title={t('CTX_COPY_SUBTITLE_ID')}
                            onClick={onCopyIdClick}
                        >
                            <Icon className={styles['menu-icon']} name={'share'} />
                            <div className={styles['context-menu-option-label']}>
                                {t('CTX_COPY_SUBTITLE_ID')}
                            </div>
                        </Button>
                        :
                        null
                    }
                </ContextMenu>
            }
        </Button>
    );
};

export default SubtitleVariant;
