import React, { forwardRef, memo, MouseEvent, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { languages } from 'stremio/common';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import styles from './AudioMenu.less';

type Props = {
    className?: string,
    selectedAudioTrackId: string | null,
    audioTracks: AudioTrack[],
    onAudioTrackSelected: (id: string) => void,
};

// What a track is called when its file does not say its language.
const WITHOUT_LANGUAGE = /^Track\s?(\d+)$/;

const AudioMenu = memo(forwardRef<HTMLDivElement, Props>(({ className, selectedAudioTrackId, audioTracks, onAudioTrackSelected }: Props, ref) => {
    const { t } = useTranslation();

    const onAudioTrackClick = useCallback(({ currentTarget }: MouseEvent) => {
        const id = currentTarget.getAttribute('data-id')!;
        onAudioTrackSelected && onAudioTrackSelected(id);
    }, [onAudioTrackSelected]);

    const getName = (lang: string, index: number) => {
        const number = !lang ? index + 1 : WITHOUT_LANGUAGE.exec(lang)?.[1];
        return number !== undefined ? t('PLAYER_SOUND_TRACK', { number }) : languages.label(lang);
    };

    const onMouseDown = (event: MouseEvent) => {
        // @ts-expect-error: Property 'audioMenuClosePrevented' does not exist on type 'MouseEvent'.
        event.nativeEvent.audioMenuClosePrevented = true;
    };

    return (
        <div ref={ref} className={classNames(className, styles['audio-menu'])} onMouseDown={onMouseDown}>
            <div className={styles['container']}>
                <h2>{t('FILM_SOUND')}</h2>
                <div className={styles['list']}>
                    {
                        audioTracks.map(({ id, label, lang }, index) => (
                            <Button
                                key={index}
                                title={label}
                                className={classNames(styles['option'], { 'selected': selectedAudioTrackId === id })}
                                aria-pressed={selectedAudioTrackId === id}
                                data-id={id}
                                onClick={onAudioTrackClick}
                            >
                                <div className={styles['info']}>
                                    <div className={styles['lang']}>
                                        {getName(lang, index)}
                                    </div>
                                    <div className={styles['label']} dir={'auto'}>
                                        {label}
                                    </div>
                                </div>
                                {
                                    selectedAudioTrackId === id ?
                                        <Icon name={'checkmark'} className={styles['icon']} />
                                        :
                                        null
                                }
                            </Button>
                        ))
                    }
                </div>
            </div>
        </div>
    );
}));

export default AudioMenu;
