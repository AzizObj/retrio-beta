// Copyright (C) 2017-2026 Smart code 203358507

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSubtitleFonts } from 'stremio/common/SubtitleFonts';
import { toRealSize } from '@stremio/stremio-video/src/subtitlesScale';
import { createSmoothText } from '@stremio/stremio-video/src/withHTMLSubtitles/smoothText';
import styles from './SubtitlesPreview.less';

type Props = {
    settings: Settings,
    position: number,
};

// The languages the sample is written in.
const SAMPLES: Record<string, string> = { ara: 'ar-AR', eng: 'en-US' };

const SubtitlesPreview = ({ settings, position }: Props) => {
    const { t, i18n } = useTranslation();
    const { fontFamily } = useSubtitleFonts(settings.subtitlesFont);
    // The first language of the subtitles, and the one of the interface when there is no sample in it.
    const wanted = SAMPLES[settings.subtitlesLanguage ?? ''] ?? i18n.language;

    // Only the language of the interface is loaded, so the sample has to ask for another one.
    const [language, setLanguage] = useState(i18n.language);
    useEffect(() => {
        let isOn = true;
        i18n.loadLanguages(wanted, () => {
            if (isOn) setLanguage(wanted);
        });
        return () => {
            isOn = false;
        };
    }, [wanted, i18n]);

    const lineStyle = useMemo(() => ({
        '--size': toRealSize(settings.subtitlesSize) / 10,
        '--outline': settings.subtitlesOutlineColor,
        color: settings.subtitlesTextColor,
        backgroundColor: settings.subtitlesBackgroundColor,
        fontWeight: settings.subtitlesBold ? 'bold' : 'normal',
        fontFamily,
    } as React.CSSProperties), [settings.subtitlesSize, settings.subtitlesOutlineColor, settings.subtitlesTextColor, settings.subtitlesBackgroundColor, settings.subtitlesBold, fontFamily]);

    const text = t('SETTINGS_SUBTITLES_PREVIEW_TEXT', { lng: language });
    const pictureRef = useRef<HTMLDivElement>(null);
    const lineRef = useRef<HTMLSpanElement>(null);
    // The same letters as over the film, also where Windows does not smooth them.
    useLayoutEffect(() => {
        if (pictureRef.current === null || lineRef.current === null) return;
        const smoothText = createSmoothText(pictureRef.current);
        smoothText.watch([lineRef.current]);
        return smoothText.clear;
    }, [lineStyle, position, text]);

    return (
        <div ref={pictureRef} className={styles['subtitles-preview']} role={'img'} aria-label={t('SETTINGS_SUBTITLES_PREVIEW')}>
            <img
                className={styles['image']}
                src={require('/assets/images/subtitles_preview.jpg')}
                alt={''}
                width={1280}
                height={720}
                decoding={'async'}
                loading={'lazy'}
            />
            <div className={styles['layer']} style={{ bottom: `${position}%`, transform: `translateY(${position}%)` }}>
                <span ref={lineRef} className={styles['line']} style={lineStyle} dir={'auto'}>{text}</span>
            </div>
        </div>
    );
};

export default SubtitlesPreview;
