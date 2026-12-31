// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import { lettersOfLongestWord } from 'stremio/common/format';
import Button from 'stremio/components/Button';
import MultiselectMenu from 'stremio/components/MultiselectMenu';
import Cell from './Cell';
import styles from './Control.less';

// What fits on a dial of two cells.
const DIAL_OPTIONS = 5;
const DIAL_LETTERS = 34;
// What fits in a window of one cell.
const WINDOW_LETTERS = 13;

type Props = {
    className?: string,
    rowId?: string,
    label: string,
    description?: string,
    title?: string | (() => string | null),
    options: MultiselectMenuOption[],
    value?: any,
    disabled?: boolean,
    // A dial as wide as the unit, whatever its options are called.
    wide?: boolean,
    onSelect: (value: any) => void,
};

// One of a few is a dial with all of them on it. One of many is a window with the chosen one, that opens the others.
const Choice = ({ className, rowId, label, description, title, options, value, disabled, wide, onSelect }: Props) => {
    const index = options.findIndex((option) => option.value === value);
    const lengths = options.map((option) => String(option.label).length);
    const letters = lengths.reduce((sum, length) => sum + length, 0);
    const isDial = index !== -1 && options.length > 1 && (wide || (options.length <= DIAL_OPTIONS && letters <= DIAL_LETTERS));

    if (!isDial) {
        return (
            <Cell className={classNames(className, styles['window'])} rowId={rowId} label={label} description={description} span={Math.max(...lengths) > WINDOW_LETTERS ? 'half' : undefined}>
                <MultiselectMenu className={styles['menu']} portal={true} title={title} options={options} value={value} disabled={disabled} onSelect={onSelect} />
            </Cell>
        );
    }

    // All the stations are as wide as the longest word needs. A cell with too little room for that takes a line of its own.
    const word = Math.max(...options.map((option) => lettersOfLongestWord(String(option.label))));

    const dial = { '--stations': options.length, '--station': index, '--letters': word } as React.CSSProperties;

    return (
        <Cell className={classNames(className, styles['dialed'])} rowId={rowId} label={label} description={description} span={wide ? 'full' : 'half'} style={dial}>
            <div className={styles['dial']} role={'radiogroup'} aria-label={label}>
                <span className={styles['needle']} aria-hidden={true} />
                {options.map((option) => (
                    <Button
                        key={String(option.value)}
                        className={classNames(styles['station'], { [styles['tuned']]: option.value === value })}
                        role={'radio'}
                        aria-checked={option.value === value}
                        activateOnSpace={true}
                        disabled={disabled}
                        onClick={() => onSelect(option.value)}
                    >
                        {option.label}
                    </Button>
                ))}
            </div>
        </Cell>
    );
};

export default Choice;
