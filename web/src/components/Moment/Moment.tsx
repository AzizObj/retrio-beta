// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import styles from './Moment.less';

type Action = { label: string, icon?: string, href?: string, onClick?: () => void, isMain?: boolean };

type Props = {
    className?: string,
    title: string,
    text?: string | null,
    // The one key that gets the person out of here. It is the main one when nothing else on the page is.
    action?: Action | null,
    // Another way out, beside it.
    other?: Action | null,
    // The cassette alone is the one that looks at its tape.
    face?: string,
    // It lies along its own tape, waits on an empty shelf, or stands on a tape as wide as the page.
    art?: 'tape' | 'shelf' | 'line',
    // Keys as high as on the pages without a rail.
    isLarge?: boolean,
    children?: React.ReactNode,
};

const FACES = {
    tape: require('./art/looking.svg'),
    shelf: require('./art/waiting.svg'),
    line: require('./art/bored.svg'),
};

// There is nothing to show, and the cassette says so.
const Moment = ({ className, title, text, action, other, face, art = 'tape', isLarge, children }: Props) => (
    <div className={classNames(className, styles['moment'])} role={'status'}>
        <div className={classNames(styles['art'], { [styles['on-shelf']]: art === 'shelf', [styles['on-line']]: art === 'line' })} aria-hidden={true}>
            {art === 'shelf' ? <div className={styles['board']} /> : <img className={styles['tape']} src={art === 'line' ? require('./art/line.svg') : require('./art/tape.svg')} alt={''} />}
            <img className={styles['face']} src={face ?? FACES[art]} alt={''} />
        </div>
        <h2 className={styles['title']}>{title}</h2>
        {text ? <p className={styles['text']}>{text}</p> : null}
        {children}
        {
            action || other ?
                <div className={classNames(styles['keys'], { [styles['large']]: isLarge })}>
                    {[action, other].map((action) => action ? (
                        <Button key={action.label} className={classNames(styles['key'], { [styles['main']]: action.isMain })} href={action.href} activateOnSpace={!action.href} onClick={action.onClick}>
                            {action.icon ? <Icon className={styles['icon']} name={action.icon} /> : null}
                            {action.label}
                        </Button>
                    ) : null)}
                </div>
                :
                null
        }
    </div>
);

export default Moment;
