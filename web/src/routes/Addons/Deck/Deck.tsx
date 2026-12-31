// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import BigTape from 'stremio/components/BigTape';
import Button from 'stremio/components/Button';
import getKeys, { type AddonKey } from '../getKeys';
import useKeyLabel from '../useKeyLabel';
import type { AddonStatus } from '../useAddonActions';
import Label from './Label';
import useTurn from './useTurn';
import styles from './Deck.less';

type Props = {
    // The one that the person rests on. None while the list is on its way.
    addon: Addon | null,
    isMine: boolean,
    status: AddonStatus | null,
    onKey: (key: AddonKey, addon: Addon) => void,
};

const REELS: [number, number] = [81, 36];
const ON_THE_SIDE: AddonKey[] = ['remove', 'share'];

// The player with one tape in it. Only the label changes with the add-on: the tape and the deck stay.
const Deck = ({ addon, isMine, status, onKey }: Props) => {
    const { t } = useTranslation();
    const getLabel = useKeyLabel(isMine);
    const { shown, last } = useTurn(addon);
    const mine = shown !== null && status?.transportUrl === shown.transportUrl ? status : null;
    const keys = shown !== null ? getKeys(shown, isMine) : [];

    const renderKey = (key: AddonKey, index: number) => {
        const isBig = index === 0 && !ON_THE_SIDE.includes(key);
        const isInstalling = key === 'install' && mine?.installing === true;
        return (
            <Button
                key={key}
                className={classNames(styles['key'], { [styles['big']]: isBig, [styles['main']]: isBig && key !== 'installed' && !isInstalling })}
                disabled={key === 'installed' || isInstalling}
                activateOnSpace={true}
                onClick={() => onKey(key, shown as Addon)}
            >
                {key === 'installed' ? <Icon className={styles['icon']} name={'checkmark'} /> : null}
                <span className={styles['key-label']}>{isInstalling ? t('ADDONS_INSTALLING') : getLabel(key)}</span>
            </Button>
        );
    };

    return (
        <div className={styles['place']}>
            <section className={styles['deck']} aria-label={shown !== null ? shown.manifest.name || shown.manifest.id : undefined}>
                <div className={styles['bay']}>
                    <BigTape reels={REELS}>
                        {last !== null ? <Label key={last.transportUrl} addon={last} leaving={true} /> : null}
                        {shown !== null ? <Label key={shown.transportUrl} addon={shown} reason={mine?.reason} /> : null}
                    </BigTape>
                </div>
                <div className={styles['keys']}>{keys.map(renderKey)}</div>
            </section>
        </div>
    );
};

export default Deck;
