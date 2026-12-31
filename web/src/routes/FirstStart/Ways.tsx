// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import CASSETTES from 'stremio/common/cassettes';
import { Button } from 'stremio/components';
import TapeLine from 'stremio/components/TapeLine';
import useFirstLanguages from './useFirstLanguages';
import { PAGE, drawTape } from './tape';
import styles from './FirstStart.less';

const TAPE = [drawTape(588)];

const WAYS = [
    { name: 'START_SERVICE', face: CASSETTES[9], to: '/start/link' },
    { name: 'START_MOVE', face: CASSETTES[5], to: '/move' },
    { name: 'START_LOOK', face: CASSETTES[3], to: '/' },
];

type Props = {
    onChoose: (to: string) => void,
};

// The one question for somebody new. Everything else is chosen for them, and said at the foot of the page.
const Ways = ({ onChoose }: Props) => {
    const { t } = useTranslation();
    const { subtitles, other, turn } = useFirstLanguages();

    return (
        <div className={styles['scene']}>
            <TapeLine className={styles['tape']} viewBox={PAGE} paths={TAPE} />
            <div className={styles['head']}>
                <h1 className={styles['title']}>{t('START_WHERE')}</h1>
                <p className={styles['text']}>{t('START_WHERE_TEXT')}</p>
            </div>
            <div className={styles['ways']}>
                {WAYS.map((way, index) => (
                    <Button key={way.name} className={styles['way']} activateOnSpace={true} onClick={() => onChoose(way.to)} {...(index === 0 ? { 'data-gamepad-first': '' } : {})}>
                        <img className={styles['cassette']} src={way.face.cassette} alt={''} draggable={false} />
                        <span className={styles['name']}>{t(way.name)}</span>
                        <span className={styles['about']}>{t(`${way.name}_TEXT`)}</span>
                    </Button>
                ))}
            </div>
            <div className={styles['set']}>
                <span className={styles['set-title']}>{t('START_SET')}</span>
                {[t('START_INTERFACE'), t(`START_SUBTITLES_${subtitles}`), t('START_SIZE')].map((text) => (
                    <span key={text} className={styles['set-one']}><Icon className={styles['tick']} name={'checkmark'} />{text}</span>
                ))}
                <Button className={styles['turn']} activateOnSpace={true} onClick={turn}><bdi lang={other.lang}>{other.name}</bdi></Button>
            </div>
        </div>
    );
};

export default Ways;
