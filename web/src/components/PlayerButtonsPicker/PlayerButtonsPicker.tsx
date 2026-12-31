// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform } from 'stremio/common';
import { MOVABLE_BUTTON_IDS, PLAYER_BUTTON_IDS, resetPlayerButtons, useCustomInterface, useInterfaceChange, type PlayerButton } from 'stremio/common/CustomInterface';
import Button from 'stremio/components/Button';
import Tile from './Tile';
import styles from './PlayerButtonsPicker.less';

type Props = {
    // What a tool does in the player, or null when this video cannot use it. The settings have no player, so they
    // leave this out and a press on a tile takes the button off the bar or puts it back.
    getAction?: (id: PlayerButton) => (() => void) | null,
};

// Every button of the player bar as a tile, in the order of the bar.
const PlayerButtonsPicker = ({ getAction }: Props) => {
    const { t } = useTranslation();
    const { shell } = usePlatform();
    const { removedButtons, buttonOrder } = useCustomInterface();
    const change = useInterfaceChange();

    const isShown = (id: PlayerButton) => {
        switch (id) {
            case 'upscaler': return shell.active && shell.capabilities.upscaler;
            default: return true;
        }
    };
    const fixed = PLAYER_BUTTON_IDS.filter((id) => !MOVABLE_BUTTON_IDS.includes(id) && isShown(id));
    const movable = buttonOrder.filter(isShown);
    const unchanged = removedButtons.length === 0 && buttonOrder.every((id, index) => id === MOVABLE_BUTTON_IDS[index]);

    return (
        <div className={styles['player-buttons-picker']}>
            <div className={styles['buttons']} role={'group'} aria-label={t('UI_PLAYER_BAR')}>
                {
                    fixed.map((id) => (
                        <Tile key={id} id={id} inBar={!removedButtons.includes(id)} />
                    ))
                }
                {
                    movable.map((id, index) => (
                        <Tile
                            key={id}
                            id={id}
                            inBar={!removedButtons.includes(id)}
                            action={getAction?.(id)}
                            neighbours={{ before: movable[index - 1], after: movable[index + 1] }}
                        />
                    ))
                }
            </div>
            <Button className={styles['reset']} role={'button'} disabled={unchanged} onClick={() => change(resetPlayerButtons)}>
                {t('UI_RESET')}
            </Button>
        </div>
    );
};

export default PlayerButtonsPicker;
