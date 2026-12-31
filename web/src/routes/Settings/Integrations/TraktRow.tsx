// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform, useToast } from 'stremio/common';
import { isTraktAuthenticated, type useTrakt } from 'stremio/common/Trakt';
import { useCore } from 'stremio/core';
import { Row, RowButton } from '../components';
import AccountKeys from './AccountKeys';

type Props = {
    profile: Profile,
    connection: ReturnType<typeof useTrakt>,
};

const TraktRow = ({ profile, connection }: Props) => {
    const { t } = useTranslation();
    const core = useCore();
    const platform = usePlatform();
    const toast = useToast();
    const { account: trakt, hasFailed } = connection;
    const state = trakt?.state ?? null;

    const lastState = useRef(state);
    useEffect(() => {
        if (lastState.current === 'waiting' && state === 'on') toast.show({ type: 'success', title: t('TRAKT_CONNECTED'), timeout: 4000 });
        lastState.current = state;
    }, [state]);

    // Stremio's servers send what this account watches. Both together would write everything down twice.
    const isOld = isTraktAuthenticated(profile);
    const leaveOld = useCallback(() => {
        core.transport.dispatch({ action: 'Ctx', args: { action: 'LogoutTrakt' } });
    }, [core]);

    const code = trakt?.code ?? '';
    const url = trakt?.url;
    const openTrakt = useCallback(() => {
        // The code is on the screen too, so whoever has no clipboard types it.
        navigator.clipboard?.writeText(code).catch(() => undefined);
        if (url !== undefined) platform.openExternal(url);
    }, [code, url, platform]);

    if (isOld) {
        return (
            <Row rowId={'trakt'} label={t('SETTINGS_TRAKT')} description={t('TRAKT_OLD')} icon={'trakt'} stackOnPhone={true}>
                <RowButton label={t('SETTINGS_TRAKT_DISCONNECT')} onClick={leaveOld} />
            </Row>
        );
    }
    if (trakt === null) return null;

    const describe = () => {
        if (hasFailed) return t('TRAKT_OFFLINE');
        if (state === 'waiting') return t('TRAKT_TYPE');
        if (state === 'again') return t('TRAKT_AGAIN');
        if (state === 'off') return t('TRAKT_DESC');
        if (trakt.waiting > 0) return t('TRAKT_WAITING', { number: trakt.waiting });
        return trakt.name ? t('TRAKT_ON', { name: trakt.name }) : t('TRAKT_ON_PLAIN');
    };

    return (
        <Row rowId={'trakt'} label={t('SETTINGS_TRAKT')} description={describe()} icon={'trakt'} stackOnPhone={true}>
            <AccountKeys connection={connection} openLabel={t('TRAKT_OPEN')} onOpen={openTrakt} />
        </Row>
    );
};

export default TraktRow;
