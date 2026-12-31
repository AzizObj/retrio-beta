// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import styles from './SideHandle.less';

type Props = {
    icon: string,
    // What it opens: the episodes, the details of a film, or the schedule of a channel.
    name: string,
    // The episode that is on.
    note: string | null,
    hidden: boolean,
    // The panel is open, so the keys go past it.
    inert: boolean,
    onClick: () => void,
};

// It stands at the edge of the window, on the side that the panel comes from, and only its icon shows. The words come out
// when somebody points at it.
const SideHandle = ({ icon, name, note, hidden, inert, onClick }: Props) => (
    <Button
        className={classNames(styles['handle'], { [styles['hidden']]: hidden })}
        aria-label={name}
        onClick={onClick}
        // Holding the mouse on the film plays it faster, but not from here.
        onMouseDown={(event: React.MouseEvent) => event.stopPropagation()}
        {...(inert ? { 'inert': '' } : null)}
    >
        <span className={styles['light']} />
        <Icon className={styles['icon']} name={icon} />
        <span className={styles['words']}>
            <strong>{name}</strong>
            {note !== null ? <small>{note}</small> : null}
        </span>
    </Button>
);

export default SideHandle;
