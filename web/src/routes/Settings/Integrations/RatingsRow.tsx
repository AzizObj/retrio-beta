// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from 'stremio/common';
import { useAccount } from 'stremio/common/Account';
import { SOURCES, askAccount, getAccount, setShown, useRatingsKey, useShownRatings, useWay, type Source } from 'stremio/common/Ratings';
import { KeySwitch } from '../components';
import RatingsAccount from './RatingsAccount';
import RatingsKey from './RatingsKey';

const NAMES: Record<Source, string> = { tomatoes: 'Rotten Tomatoes', letterboxd: 'Letterboxd', trakt: 'Trakt' };

const RatingsRow = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const connection = useAccount(askAccount, getAccount());
    const { key } = useRatingsKey();
    const isOn = useWay() !== null;
    const shown = useShownRatings();
    const [wantsKey, setWantsKey] = useState(false);
    const onKey = useCallback(() => setWantsKey(true), []);
    const onAccount = useCallback(() => setWantsKey(false), []);

    // Without a number of the app at MDBList there is no account to offer. A key that is there already stays as it is.
    const state = connection.account?.state ?? 'none';
    const isShared = connection.account?.shared === true;
    const isAccount = state !== 'none' && (state !== 'off' || (key === null && !wantsKey));

    const onToggle = useCallback((source: Source) => {
        try {
            setShown(source, !shown.includes(source));
        } catch (error) {
            toast.show({ type: 'error', title: t('UI_SAVE_ERROR'), timeout: 4000 });
            console.error('Ratings', error);
        }
    }, [shown, t, toast]);

    return (
        <React.Fragment>
            {
                isAccount ?
                    <RatingsAccount connection={connection} isShared={isShared} onKey={onKey} />
                    :
                    <RatingsKey isShared={isShared} onAccount={state !== 'none' ? onAccount : null} />
            }
            {
                isOn ?
                    SOURCES.map((source) => (
                        <KeySwitch key={source} rowId={`ratings-${source}`} label={NAMES[source]} checked={shown.includes(source)} onClick={() => onToggle(source)} />
                    ))
                    :
                    null
            }
        </React.Fragment>
    );
};

export default RatingsRow;
