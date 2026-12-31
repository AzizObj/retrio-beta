// Copyright (C) 2017-2025 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import classNames from 'classnames';
import type { Kind } from '../parts';
import styles from './SkipPart.less';

const LABELS: Record<Kind, string> = {
    recap: 'FILM_SKIP_RECAP',
    intro: 'FILM_SKIP_INTRO',
    credits: 'FILM_SKIP_CREDITS',
    preview: 'FILM_SKIP_PREVIEW',
};

// Only these two are skipped without a press.
const BACK_LABELS: Partial<Record<Kind, string>> = {
    recap: 'FILM_BACK_TO_RECAP',
    intro: 'FILM_BACK_TO_INTRO',
};

type Props = {
    className?: string,
    kind: Kind,
    // Nothing of the story follows, so the button goes to the next episode.
    toNext?: boolean,
    // It was skipped already, and the button goes back to it.
    isDone?: boolean,
    offered: boolean,
    onClick: () => void,
    onDismiss: () => void,
};

const SkipPart = ({ className, kind, toNext, isDone, offered, onClick, onDismiss }: Props) => {
    const { t } = useTranslation();
    const label = (isDone ? BACK_LABELS[kind] : undefined) ?? (toNext ? 'FILM_NEXT' : LABELS[kind]);

    return (
        <div className={classNames(className, styles['skip-part'])} data-over-the-video={''} {...(offered ? { 'data-closes-first': '' } : {})}>
            <Button className={styles['dismiss']} onClick={onDismiss} aria-label={t('PLAYER_NEXT_VIDEO_BUTTON_DISMISS')}>
                <Icon name={'close'} />
            </Button>
            <Button className={styles['skip']} onClick={onClick} title={'Shift + S'} {...(isDone ? {} : { 'data-gamepad-first': '' })}>
                <img src={require('../art/moment-skip-intro.svg')} alt={''} />
                {t(label)}
                <Icon name={isDone ? 'reset' : 'skip-intro'} />
            </Button>
        </div>
    );
};

export default SkipPart;
