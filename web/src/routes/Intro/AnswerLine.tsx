// Copyright (C) 2026 The Noir Authors

import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import WrittenLine from 'stremio/components/WrittenLine';
import styles from './Intro.less';

const CredentialsTextInput = require('./CredentialsTextInput');

type Props = {
    name: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
};

type PasswordProps = Props & {
    isNew?: boolean,
    // Words at the end of the line, for the second of two.
    note?: string,
};

const getValue = (event: React.ChangeEvent<HTMLInputElement>) => event.currentTarget.value;

export const EmailLine = ({ name, label, value, onChange }: Props) => (
    <WrittenLine className={styles['answer']} text={value}>
        <CredentialsTextInput
            type={'email'}
            name={name}
            autoComplete={'username'}
            enterKeyHint={'next'}
            dir={'ltr'}
            aria-label={label}
            placeholder={'you@example.com'}
            value={value}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange(getValue(event))}
        />
    </WrittenLine>
);

// Its letters never lie in the page as text: only the input holds them.
export const PasswordLine = ({ name, label, value, isNew, note, onChange }: PasswordProps) => {
    const { t } = useTranslation();
    const [isShown, setIsShown] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    const onToggle = () => {
        setIsShown(!isShown);
        inputRef.current?.focus();
    };

    return (
        <div className={styles['answer']}>
            <CredentialsTextInput
                ref={inputRef}
                className={isShown ? styles['shown'] : styles['hidden']}
                type={isShown ? 'text' : 'password'}
                name={name}
                autoComplete={isNew ? 'new-password' : 'current-password'}
                enterKeyHint={'go'}
                dir={'ltr'}
                aria-label={label}
                value={value}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange(getValue(event))}
            />
            {note ? <span className={styles['note']} aria-hidden={true}>{note}</span> : null}
            <Button className={styles['eye']} title={t(isShown ? 'SIGN_IN_HIDE_PASSWORD' : 'SIGN_IN_SHOW_PASSWORD')} role={'switch'} aria-checked={isShown} activateOnSpace={true} onClick={onToggle}>
                <Icon className={styles['icon']} name={'eye'} />
            </Button>
        </div>
    );
};
