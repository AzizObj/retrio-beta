// Copyright (C) 2026 The Noir Authors

import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import ActionMenu from 'stremio/components/ActionMenu';
import Button from 'stremio/components/Button';
import { Tooltip } from 'stremio/common/Tooltips';
import useMediaQuery from 'stremio/common/useMediaQuery';
import screenSizes from 'stremio/common/screen-sizes.less';
import type { DeckKey } from './useDeckKeys';
import styles from './DeckKeys.less';

type Props = {
    className?: string,
    keys: DeckKey[],
};

// These stay on the bar, and the last one of them only where there is room. The others wait behind one key.
const USUAL = ['trailer', 'library', 'watched'];
const USUAL_NARROW = ['trailer', 'library'];

const DeckKeys = ({ className, keys }: Props) => {
    const { t } = useTranslation();
    const isNarrow = useMediaQuery(`(max-width: ${screenSizes.medium})`);
    const usual = keys.filter(({ id }) => (isNarrow ? USUAL_NARROW : USUAL).includes(id));
    // A key that only hides one other key says less than that key itself.
    const shown = keys.length - usual.length === 1 ? keys : usual;
    const others = keys.filter((key) => !shown.includes(key) && !key.disabled && !key.pending);

    const onSelect = useCallback(({ value }: { value: string }) => {
        others.find(({ id }) => id === value)?.onClick?.();
    }, [others]);

    return (
        <div className={classNames(className, styles['keys'])}>
            {
                shown.map(({ id, icon, label, on, disabled = false, pending = false, href, onClick }) => (
                    <Button
                        key={id}
                        className={classNames(styles['key'], { [styles['on']]: on, 'disabled': disabled })}
                        aria-label={label}
                        aria-pressed={on}
                        aria-disabled={disabled || pending}
                        href={href}
                        onClick={disabled || pending ? undefined : onClick}
                    >
                        <Tooltip label={label} position={'top'} />
                        <Icon className={styles['icon']} name={icon} />
                    </Button>
                ))
            }
            {
                others.length > 0 ?
                    <ActionMenu
                        className={styles['key']}
                        title={t('MORE')}
                        options={others.map(({ id, label }) => ({ value: id, label }))}
                        onSelect={onSelect}
                    >
                        <Icon className={styles['icon']} name={'more-horizontal'} />
                    </ActionMenu>
                    :
                    null
            }
        </div>
    );
};

export default DeckKeys;
