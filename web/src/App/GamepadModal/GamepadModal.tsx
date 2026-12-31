// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import { useGamepad } from 'stremio/services';
import type { ControllerType } from 'stremio/services/GamepadContext';
import Guide from '../Guide';
import GamepadDiagram from './GamepadDiagram';
import styles from './styles.less';

const LEFT = '←';
const RIGHT = '→';
const UP = '↑';
const DOWN = '↓';

type FaceLabels = {
    bottom: string;
    right: string;
    left: string;
    top: string;
    lb: string;
    rb: string;
    menu: string;
};

const LABELS: Record<ControllerType, FaceLabels> = {
    playstation: {
        bottom: '✕', right: '○', left: '□', top: '△',
        lb: 'L1', rb: 'R1',
        menu: 'Options',
    },
    xbox: {
        bottom: 'A', right: 'B', left: 'X', top: 'Y',
        lb: 'LB', rb: 'RB',
        menu: 'Menu',
    },
    generic: {
        bottom: '✕', right: '○', left: '□', top: '△',
        lb: 'L1', rb: 'R1',
        menu: 'Start',
    },
};

type Props = {
    onClose: () => void,
};

const GamepadModal = ({ onClose }: Props) => {
    const { t } = useTranslation();
    const gamepad = useGamepad();

    const labels = LABELS[gamepad?.controllerType ?? 'generic'];

    return (
        <Guide className={styles['gamepad-modal']} title={t('GAMEPAD_CONTROLS_TITLE')} onClose={onClose}>
            <div className={styles['backdrop']} onClick={onClose} />

            <div className={styles['container']}>
                <div className={styles['header']}>
                    <div className={styles['title']}>
                        {t('GAMEPAD_CONTROLS_TITLE')}
                    </div>

                    <Button className={styles['close-button']} title={t('BUTTON_CLOSE')} onClick={onClose}>
                        <Icon className={styles['icon']} name={'close'} />
                    </Button>
                </div>

                <div className={styles['content']}>
                    <GamepadDiagram />

                    <div className={styles['sections']}>
                        <div className={styles['section']}>
                            <div className={styles['section-title']}>{t('GAMEPAD_SECTION_NAVIGATION')}</div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{t('GAMEPAD_LEFT_STICK')}</kbd>
                                <span className={styles['dir']} />
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_NAVIGATE')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{labels.bottom}</kbd>
                                <span className={styles['dir']} />
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_SELECT')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{labels.right}</kbd>
                                <span className={styles['dir']} />
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_BACK')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{labels.top}</kbd>
                                <span className={styles['dir']} />
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_FULLSCREEN')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{labels.left}</kbd>
                                <span className={styles['dir']} />
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_GUIDE')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{labels.menu}</kbd>
                                <span className={styles['dir']} />
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_OPTIONS')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{labels.lb}</kbd>
                                <span className={styles['dir']} />
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_PREV_TAB')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{labels.rb}</kbd>
                                <span className={styles['dir']} />
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_NEXT_TAB')}</span>
                            </div>
                        </div>

                        <div className={styles['section']}>
                            <div className={styles['section-title']}>{t('GAMEPAD_SECTION_PLAYER')}</div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{labels.left}</kbd>
                                <span className={styles['dir']} />
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_PLAY_PAUSE')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{t('GAMEPAD_RIGHT_STICK')}</kbd>
                                <span className={styles['dir']}>{LEFT}</span>
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_SEEK_BACK')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{t('GAMEPAD_RIGHT_STICK')}</kbd>
                                <span className={styles['dir']}>{RIGHT}</span>
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_SEEK_FWD')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{t('GAMEPAD_RIGHT_STICK')}</kbd>
                                <span className={styles['dir']}>{UP}</span>
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_VOL_UP')}</span>
                            </div>
                            <div className={styles['mapping']}>
                                <kbd className={styles['kbd']}>{t('GAMEPAD_RIGHT_STICK')}</kbd>
                                <span className={styles['dir']}>{DOWN}</span>
                                <span className={styles['action']}>{t('GAMEPAD_ACTION_VOL_DOWN')}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </Guide>
    );
};

export default GamepadModal;
