// Copyright (C) 2026 The Noir Authors

import React, { memo } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import ActionMenu from 'stremio/components/ActionMenu/ActionMenu';
import Button from 'stremio/components/Button';
import useCutText from 'stremio/common/useCutText';
import getKeys, { type AddonKey } from '../getKeys';
import Logo from '../Logo';
import useKeyLabel from '../useKeyLabel';
import useTypes from '../useTypes';
import styles from './Row.less';

type Props = {
    addon: Addon,
    isMine: boolean,
    chosen: boolean,
    // Without the deck beside the list, the row itself has what can be done.
    withDeck: boolean,
    onPoint: (transportUrl: string) => void,
    onLeave: () => void,
    onChoose: (transportUrl: string) => void,
    onOpen: (transportUrl: string) => void,
    onKey: (key: AddonKey, addon: Addon) => void,
};

const Row = memo(({ addon, isMine, chosen, withDeck, onPoint, onLeave, onChoose, onOpen, onKey }: Props) => {
    const { t } = useTranslation();
    const getLabel = useKeyLabel(isMine);
    const { transportUrl, manifest: { id, name, types } } = addon;
    const title = name || id;
    const nameRef = useCutText<HTMLSpanElement>(title);
    const about = useTypes(types);
    const isInstalled = !isMine && addon.installed;
    const keys = withDeck ? [] : getKeys(addon, isMine).filter((key) => key !== 'installed');
    // Rows that go by under a mouse that stands still are not pointed at.
    const onMouseMove = ({ movementX, movementY }: React.MouseEvent) => {
        if (movementX !== 0 || movementY !== 0) onPoint(transportUrl);
    };

    return (
        <div className={classNames(styles['line'], { [styles['chosen']]: chosen && withDeck })}>
            <Button
                className={styles['row']}
                role={'button'}
                aria-current={chosen}
                aria-label={[title, about, isInstalled ? t('ADDON_INSTALLED') : null].filter(Boolean).join(', ')}
                tabIndex={chosen ? 0 : -1}
                activateOnSpace={true}
                onMouseMove={onMouseMove}
                onMouseLeave={onLeave}
                onFocus={() => onChoose(transportUrl)}
                onClick={() => onOpen(transportUrl)}
            >
                <Logo className={styles['logo']} addon={addon} />
                <span className={styles['words']}>
                    <span ref={nameRef} className={styles['name']} dir={'auto'}>{title}</span>
                    <span className={styles['types']}>
                        {isInstalled ? <Icon className={styles['check']} name={'checkmark'} /> : null}
                        <span className={styles['types-label']}>{about}</span>
                    </span>
                </span>
            </Button>
            {
                keys.length > 0 ?
                    <ActionMenu
                        className={styles['more']}
                        title={t('MORE')}
                        options={keys.map((key) => ({ value: key, label: getLabel(key) }))}
                        onSelect={({ value }) => onKey(value as AddonKey, addon)}
                    >
                        <Icon className={styles['icon']} name={'more-horizontal'} />
                    </ActionMenu>
                    :
                    null
            }
        </div>
    );
});

Row.displayName = 'Row';

export default Row;
