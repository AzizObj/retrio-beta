// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { PLAYER_BUTTONS, movePlayerButton, togglePlayerButton, useInterfaceChange, type PlayerButton } from 'stremio/common/CustomInterface';
import Button from 'stremio/components/Button';
import styles from './Tile.less';

type Props = {
    id: PlayerButton,
    inBar: boolean,
    // A press on the tile does this, and the mark in the corner becomes a button of its own. Null is a tool that
    // cannot be used now. Without an action the whole tile takes the button off the bar or puts it back.
    action?: (() => void) | null,
    // The buttons on both sides. One that is missing is the end of the row. Without them the place is fixed.
    neighbours?: { before?: PlayerButton, after?: PlayerButton },
};

const Tile = ({ id, inBar, action, neighbours }: Props) => {
    const { t, i18n } = useTranslation();
    // The tiles stand in the order of the bar, which starts at the right in Arabic.
    const turned = i18n.dir() === 'rtl';
    const change = useInterfaceChange();
    const { icon, name } = PLAYER_BUTTONS[id];
    const button = t(name);
    const toggle = () => change(() => togglePlayerButton(id));

    const renderMove = (icon: string, label: string, target?: PlayerButton) => (
        <Button
            className={styles['move']}
            role={'button'}
            title={label}
            aria-label={label}
            disabled={target === undefined}
            onClick={() => target !== undefined && change(() => movePlayerButton(id, target))}
        >
            <Icon className={styles['icon']} name={icon} />
        </Button>
    );

    return (
        <div className={classNames(styles['tile'], { [styles['in-bar']]: inBar })}>
            <Button
                className={styles['button']}
                role={'button'}
                aria-pressed={action === undefined ? inBar : undefined}
                disabled={action === null}
                onClick={action ?? toggle}
            >
                <Icon className={styles['icon']} name={icon} />
                <div className={styles['name']} dir={'auto'}>{button}</div>
                <span className={styles['lamp']} />
            </Button>
            {
                action !== undefined &&
                    <Button className={styles['mark']} role={'button'} aria-label={t('UI_PLAYER_TOOL_IN_BAR', { button })} aria-pressed={inBar} onClick={toggle}>
                        <Icon className={styles['icon']} name={inBar ? 'checkmark' : 'add'} />
                    </Button>
            }
            {
                neighbours !== undefined ?
                    <div className={styles['moves']}>
                        {renderMove('chevron-back', t(turned ? 'UI_PLAYER_MOVE_RIGHT' : 'UI_PLAYER_MOVE_LEFT', { button }), neighbours.before)}
                        {renderMove('chevron-forward', t(turned ? 'UI_PLAYER_MOVE_LEFT' : 'UI_PLAYER_MOVE_RIGHT', { button }), neighbours.after)}
                    </div>
                    :
                    null
            }
        </div>
    );
};

export default Tile;
