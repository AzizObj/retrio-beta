// Copyright (C) 2017-2025 Smart code 203358507

import React, { ChangeEvent, forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import classNames from 'classnames';
import { toPlainDigits } from 'stremio/common/format';
import TextInput from '../TextInput';
import styles from './PinCode.less';

const CODE_LENGTH = 4;

type Props = {
    className?: string,
    label: string,
    value: string,
    // The next number while somebody turns it with a gamepad.
    guess?: number | null,
    small?: boolean,
    autoFocus?: boolean,
    disabled?: boolean,
    // Under the numbers, with room for it unless the page says it itself. A new one puts the person back in the first box.
    error?: string | null,
    // For a page that says itself what is wrong, and what the PIN is for.
    isRefused?: boolean,
    describedBy?: string,
    onChange: (code: string) => void,
    onSubmit?: () => void,
};

const PinCode = forwardRef<HTMLInputElement | null, Props>(({ className, label, value, guess = null, small, autoFocus, disabled, error, isRefused, describedBy, onChange, onSubmit }, ref) => {
    const input = useRef<HTMLInputElement>(null);
    useImperativeHandle<HTMLInputElement | null, HTMLInputElement | null>(ref, () => input.current, []);
    const [focused, setFocused] = useState(false);

    const onInput = (event: ChangeEvent<HTMLInputElement>) => {
        onChange(toPlainDigits(event.target.value).replace(/\D/g, '').slice(0, CODE_LENGTH));
    };

    useEffect(() => {
        if (error) input.current?.focus();
    }, [error]);

    return (
        <div className={classNames(className, styles['pin-code'], { [styles['small']]: small })}>
            {/* The numbers go from left to right in every language. */}
            <div className={styles['boxes']} dir={'ltr'}>
                {Array.from({ length: CODE_LENGTH }, (_, index) => (
                    <div key={index} className={classNames(styles['box'], { [styles['filled']]: index < value.length, [styles['current']]: (focused || guess !== null) && index === Math.min(value.length, CODE_LENGTH - 1) })}>
                        {guess !== null && index === value.length ? guess : null}
                    </div>
                ))}
                <TextInput
                    ref={input}
                    className={styles['input']}
                    type={'text'}
                    inputMode={'numeric'}
                    pattern={'[0-9]*'}
                    aria-label={label}
                    aria-invalid={isRefused || !!error}
                    aria-describedby={describedBy}
                    value={value}
                    readOnly={disabled}
                    autoFocus={autoFocus}
                    data-autofocus={autoFocus ? true : undefined}
                    onChange={onInput}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    onSubmit={onSubmit}
                />
            </div>
            {error !== undefined ? <p className={styles['error']} role={'alert'}>{error}</p> : null}
        </div>
    );
});

PinCode.displayName = 'PinCode';

export default PinCode;
