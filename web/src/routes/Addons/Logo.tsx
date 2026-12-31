// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { withoutOldPicture } from 'stremio/common/Films/oldPictures';
import getTint from 'stremio/common/getTint';
import Image from 'stremio/components/Image';
import styles from './Logo.less';

type Props = {
    className?: string,
    addon: Addon,
};

// Many logos are white with nothing behind them, so they stand on a dark tile. One without a logo has a tile of its color.
const Logo = ({ className, addon: { manifest: { id, logo } } }: Props) => (
    <span className={classNames(className, styles['logo'])} style={{ '--tint': getTint(id) } as React.CSSProperties} aria-hidden={true}>
        <Image className={styles['picture']} src={withoutOldPicture(logo) ?? undefined} alt={''} draggable={false} renderFallback={() => <Icon className={styles['icon']} name={'addons'} />} />
    </span>
);

export default Logo;
