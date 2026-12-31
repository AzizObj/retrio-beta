// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform, useToast } from 'stremio/common';
import type { Account, Connection } from 'stremio/common/Account';
import { fetchUsed } from 'stremio/common/Ratings';
import { Row, RowButton } from '../components';
import AccountKeys from './AccountKeys';

type Props = {
    connection: Connection<Account>,
    // The scores show without an account too.
    isShared: boolean,
    // For whoever would rather paste a key.
    onKey: () => void,
};

// The scores with the free MDBList account of the person: one press here, and one yes at MDBList.
const RatingsAccount = ({ connection, isShared, onKey }: Props) => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const toast = useToast();
    const { account, hasFailed } = connection;
    const state = account?.state ?? null;
    const [used, setUsed] = useState<Awaited<ReturnType<typeof fetchUsed>>>(null);

    const url = account?.url;
    const open = useCallback(() => {
        if (url !== undefined) platform.openExternal(url);
    }, [url, platform]);

    const lastState = useRef(state);
    useEffect(() => {
        // The address has the code in it already, so their page is the whole next step.
        if (state === 'waiting' && lastState.current !== null && lastState.current !== 'waiting') open();
        if (state === 'on' && lastState.current === 'waiting') toast.show({ type: 'success', title: t('RATINGS_SAVED'), timeout: 4000 });
        lastState.current = state;
    }, [state]);

    // How much of the day is used. It costs nothing that the person would notice, and only here.
    useEffect(() => {
        setUsed(null);
        if (state !== 'on') return;

        let current = true;
        fetchUsed().then((found) => current && setUsed(found), () => undefined);
        return () => {
            current = false;
        };
    }, [state]);

    const describe = () => {
        if (hasFailed) return t('RATINGS_OFFLINE');
        switch (state) {
            case 'waiting': return t('RATINGS_ACCOUNT_WAITING');
            case 'again': return t('RATINGS_ACCOUNT_AGAIN');
            case 'on': return used !== null && used.limit > 0 ? t('RATINGS_CONNECTED', used) : t('RATINGS_CONNECTED_PLAIN');
            default: return t(isShared ? 'RATINGS_SHARED' : 'RATINGS_ACCOUNT_DESC');
        }
    };

    return (
        <Row rowId={'ratings'} label={t('RATINGS')} description={describe()} icon={'star'} stackOnPhone={true}>
            {state === 'off' ? <RowButton label={t('RATINGS_USE_KEY')} onClick={onKey} /> : null}
            <AccountKeys connection={connection} openLabel={t('RATINGS_OPEN')} onOpen={open} />
        </Row>
    );
};

export default RatingsAccount;
