// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from 'stremio/common';
import { cleanKey, fetchAccount, isMdblistError, removeKey, saveKey, useRatingsKey, type KeyAccount } from 'stremio/common/Ratings';
import TextInput from 'stremio/components/TextInput';
import { Row, RowButton } from '../components';
import styles from './KeyInput.less';

// Where MDBList shows the key of a signed-in person.
const KEY_PAGE = 'https://mdblist.com/preferences/';

type Props = {
    // The scores show without a key too.
    isShared: boolean,
    // Back to the easier way, where there is one.
    onAccount: (() => void) | null,
};

// The scores with a key that the person copies from MDBList.
const RatingsKey = ({ isShared, onAccount }: Props) => {
    const { t } = useTranslation();
    const toast = useToast();
    const { key, refused } = useRatingsKey();
    const [text, setText] = useState('');
    const [checking, setChecking] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [account, setAccount] = useState<KeyAccount | null>(null);

    // How much of the day is used. It costs nothing that the person would notice, and only here.
    useEffect(() => {
        setAccount(null);
        if (key === null || refused) return;

        let current = true;
        fetchAccount(key).then((found) => current && setAccount(found), () => undefined);
        return () => {
            current = false;
        };
    }, [key, refused]);

    const onSave = useCallback(() => {
        if (checking) return;

        const cleaned = cleanKey(text);
        if (cleaned === null) {
            setProblem(t('RATINGS_KEY_WRONG'));
            return;
        }

        setChecking(true);
        setProblem(null);
        const accept = () => {
            saveKey(cleaned);
            setText('');
            toast.show({ type: 'success', title: t('RATINGS_SAVED'), timeout: 4000 });
        };
        fetchAccount(cleaned).then(accept, (error) => {
            // Too many requests for now still means that MDBList knows the key.
            if (isMdblistError(error) && error.failure === 'limit') accept();
            else setProblem(t(isMdblistError(error) && error.failure === 'key' ? 'RATINGS_KEY_REFUSED' : 'RATINGS_OFFLINE'));
        }).catch((error) => {
            setProblem(t('UI_SAVE_ERROR'));
            console.error('Ratings', error);
        }).finally(() => setChecking(false));
    }, [text, checking, t, toast]);

    const onChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        setText(event.target.value);
        setProblem(null);
    }, []);

    const description = key === null ?
        problem ?? t(isShared ? 'RATINGS_SHARED' : 'RATINGS_DESC')
        :
        refused ?
            t('RATINGS_REFUSED')
            :
            account?.used !== null && account?.used !== undefined && account.limit !== null ?
                t('RATINGS_CONNECTED', { used: account.used, limit: account.limit })
                :
                t('RATINGS_CONNECTED_PLAIN');

    if (key !== null) {
        return (
            <Row rowId={'ratings'} label={t('RATINGS')} description={description} icon={'star'} stackOnPhone={true}>
                <RowButton label={t('RATINGS_REMOVE')} onClick={removeKey} />
            </Row>
        );
    }
    return (
        <Row rowId={'ratings'} label={t('RATINGS')} description={description} icon={'star'} stackOnPhone={true}>
            <label className={styles['key']}>
                <TextInput
                    className={styles['input']}
                    type={'password'}
                    value={text}
                    placeholder={t('RATINGS_KEY')}
                    aria-label={t('RATINGS_KEY')}
                    aria-invalid={problem !== null}
                    readOnly={checking}
                    onChange={onChange}
                    onSubmit={onSave}
                />
            </label>
            {
                text.trim().length > 0 ?
                    <RowButton label={checking ? t('RATINGS_CHECKING') : t('RATINGS_SAVE')} variant={'primary'} disabled={checking} onClick={onSave} />
                    :
                    <RowButton label={t('RATINGS_GET_KEY')} href={KEY_PAGE} external={true} />
            }
            {onAccount !== null ? <RowButton label={t('RATINGS_USE_ACCOUNT')} onClick={onAccount} /> : null}
        </Row>
    );
};

export default RatingsKey;
