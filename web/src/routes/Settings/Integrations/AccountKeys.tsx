// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Account, Connection } from 'stremio/common/Account';
import { RowButton } from '../components';
import styles from './AccountKeys.less';

type Props = {
    connection: Connection<Account>,
    // Opens the page of the site where the person allows the app.
    openLabel: string,
    onOpen: () => void,
};

// What can be done about an account: connect it, go to the site with the code, or leave.
const AccountKeys = ({ connection, openLabel, onOpen }: Props) => {
    const { t } = useTranslation();
    const { account, isBusy, connect, leave } = connection;
    const code = account?.code ?? '';

    switch (account?.state) {
        case 'waiting':
            return (
                <div className={styles['waiting']}>
                    <div className={styles['code']} dir={'ltr'} role={'status'} aria-label={t('ACCOUNT_CODE', { code })}>{code}</div>
                    <RowButton label={openLabel} variant={'primary'} external={true} onClick={onOpen} />
                    <RowButton label={t('ACCOUNT_CANCEL')} disabled={isBusy} onClick={leave} />
                </div>
            );
        case 'on':
            return <RowButton label={t('ACCOUNT_LEAVE')} disabled={isBusy} onClick={leave} />;
        default:
            return (
                <RowButton
                    label={t(isBusy ? 'ACCOUNT_CONNECTING' : 'ACCOUNT_CONNECT')}
                    variant={account?.state === 'again' ? 'primary' : undefined}
                    disabled={isBusy}
                    onClick={connect}
                />
            );
    }
};

export default AccountKeys;
