// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { useParams } from 'react-router';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { withCoreSuspender } from 'stremio/common/CoreSuspender';
import useCutText from 'stremio/common/useCutText';
import useMediaQuery from 'stremio/common/useMediaQuery';
import useSecondChance from 'stremio/common/useSecondChance';
import { useProfiles } from 'stremio/common/useProfiles';
import useRest from 'stremio/common/useRest';
import screenSizes from 'stremio/common/screen-sizes.less';
import { AddonDetailsModal, Button, MainNavBars, MultiselectMenu, SearchBar, SegmentedControl } from 'stremio/components';
import AskToRemove from 'stremio/components/AskToRemove';
import Moment from 'stremio/components/Moment';
import Deck from './Deck';
import { AddByLink, ShareAddon } from './Dialogs';
import type { AddonKey } from './getKeys';
import Row from './Row';
import useAddonActions from './useAddonActions';
import useAddonDetailsTransportUrl from './useAddonDetailsTransportUrl';
import useInstalledAddons from './useInstalledAddons';
import useRemoteAddons from './useRemoteAddons';
import useSources from './useSources';
import styles from './Addons.less';

// How long the pointer rests on one before it is the chosen one.
const REST = 120;
const BLOCKS = 7;
// More sources than this do not fit beside the rest of the line.
const SHOWN_SOURCES = 4;

type Dialog = { is: 'link' } | { is: 'remove' | 'share', addon: Addon };

const matches = (search: string) => ({ manifest: { name, description } }: Addon) => {
    return [name, description].some((text) => typeof text === 'string' && text.toLowerCase().includes(search));
};

// One tape in a deck shows the add-on that the person rests on, and the list stands beside it.
const Addons = () => {
    const { t } = useTranslation();
    const { type, transportUrl, catalogId } = useParams();
    const [queryParams] = useSearchParams();
    const urlParams = useMemo(() => ({ type, transportUrl, catalogId }), [type, transportUrl, catalogId]);
    const installedAddons = useInstalledAddons(urlParams);
    const [remoteAddons, reload] = useRemoteAddons(urlParams);
    const { source, type: typeSelect, official } = useSources(installedAddons, remoteAddons);
    const { currentProfile } = useProfiles();
    const [detailsUrl, setDetailsUrl] = useAddonDetailsTransportUrl(urlParams);
    const { status, install, remove, configure } = useAddonActions(setDetailsUrl);
    const withDeck = useMediaQuery(`(min-width: ${parseInt(screenSizes.xsmall) + 1}px)`);

    const [search, setSearch] = useState('');
    const [dialog, setDialog] = useState<Dialog | null>(null);
    const closeDialog = useCallback(() => setDialog(null), []);

    const isMine = installedAddons.selected !== null;
    const answer = remoteAddons.selected !== null ? remoteAddons.catalog?.content : null;
    const failed = !isMine && answer?.type === 'Err';
    useSecondChance(failed, reload);
    const all = isMine ? installedAddons.catalog : answer?.type === 'Ready' ? answer.content as Addon[] : null;
    const isEmpty = isMine && installedAddons.catalog.length === 0 && installedAddons.selected?.request.type === null;
    const addons = useMemo(() => {
        const word = search.trim().toLowerCase();
        return all !== null && word !== '' ? all.filter(matches(word)) : all;
    }, [all, search]);

    // The one in the deck: the first until the person goes to another one. The next one takes the place of one that was
    // removed, and the last one stays while nothing is found, as long as the list has it.
    const listRef = useRef<HTMLDivElement>(null);
    const [chosenUrl, setChosenUrl] = useState<string | null>(null);
    const lastIndex = useRef(0);
    const lastShown = useRef<Addon | null>(null);
    const found = addons?.findIndex(({ transportUrl }) => transportUrl === chosenUrl) ?? -1;
    const index = found >= 0 ? found : Math.min(chosenUrl !== null ? lastIndex.current : 0, (addons?.length ?? 0) - 1);
    const chosen = addons?.[index] ?? null;
    useEffect(() => {
        if (chosen !== null) lastIndex.current = index;
    }, [chosen, index]);
    if (chosen !== null) lastShown.current = chosen;
    else lastShown.current = all?.find(({ transportUrl }) => transportUrl === lastShown.current?.transportUrl) ?? null;

    const { point, leave } = useRest(setChosenUrl, REST);
    const onChoose = useCallback((transportUrl: string) => {
        leave();
        setChosenUrl(transportUrl);
    }, [leave]);

    // Another list starts from its beginning.
    useLayoutEffect(() => {
        leave();
        setChosenUrl(null);
        setSearch('');
        listRef.current?.scrollTo(0, 0);
    }, [urlParams, leave]);
    useLayoutEffect(closeDialog, [urlParams, queryParams, closeDialog]);

    const onKey = useCallback((key: AddonKey, addon: Addon) => {
        if (key === 'install') install(addon);
        else if (key === 'configure') configure(addon);
        else if (key === 'remove' || key === 'share') setDialog({ is: key, addon });
    }, [install, configure]);

    // The list is one stop of the Tab key, and the arrows go along it.
    const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
        if (step === undefined || addons === null || addons.length === 0 || !(event.target as HTMLElement).matches('[aria-current]')) return;
        event.preventDefault();
        event.stopPropagation();
        const next = Math.max(0, Math.min(addons.length - 1, index + step));
        event.currentTarget.querySelectorAll<HTMLElement>('[aria-current]')[next]?.focus();
    };

    const title = t('ADDONS_PAGE');
    const titleRef = useCutText<HTMLHeadingElement>(title);

    if (currentProfile?.canManageAddons === false) {
        return (
            <MainNavBars className={styles['addons-container']} route={'addons'}>
                <div className={styles['nothing']}>
                    <Moment title={t('ADDONS_NOT_ALLOWED')} text={t('USER_PROFILES_ADDONS_ACCESS_DENIED')} />
                </div>
            </MainNavBars>
        );
    }

    const renderList = () => {
        if (addons === null) {
            return Array(BLOCKS).fill(null).map((_, index) => <div key={index} className={styles['block']} />);
        }

        if (addons.length === 0) {
            return <p className={styles['no-match']}>{t('ADDONS_NO_MATCH')}</p>;
        }

        return addons.map((addon) => (
            <Row
                key={addon.transportUrl}
                addon={addon}
                isMine={isMine}
                chosen={addon === chosen}
                withDeck={withDeck}
                onPoint={point}
                onLeave={leave}
                onChoose={onChoose}
                onOpen={setDetailsUrl}
                onKey={onKey}
            />
        ));
    };

    return (
        <MainNavBars className={styles['addons-container']} route={'addons'}>
            <div className={classNames(styles['addons'], 'animation-fade-in')}>
                <header className={styles['head']}>
                    <h1 ref={titleRef} className={styles['page-title']}>{title}</h1>
                    {
                        source.options.length > SHOWN_SOURCES ?
                            <MultiselectMenu className={styles['select']} {...source} />
                            :
                            <SegmentedControl options={source.options} value={source.value ?? null} ariaLabel={t('ADDONS_WHOSE')} onSelect={source.onSelect} />
                    }
                    {
                        isEmpty ?
                            null
                            :
                            <React.Fragment>
                                {typeSelect.options.length > 1 ? <MultiselectMenu className={styles['select']} {...typeSelect} /> : null}
                                <SearchBar className={styles['search']} title={t('ADDONS_SEARCH')} value={search} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setSearch(event.currentTarget.value)} />
                                <Button className={styles['add']} title={t('ADDONS_ADD_BY_LINK')} activateOnSpace={true} onClick={() => setDialog({ is: 'link' })}>
                                    <Icon className={styles['icon']} name={'link'} />
                                    <span className={styles['add-label']}>{t('ADDONS_ADD_BY_LINK')}</span>
                                </Button>
                            </React.Fragment>
                    }
                </header>
                {
                    isEmpty ?
                        <div className={styles['nothing']}>
                            <Moment
                                title={t('ADDONS_EMPTY')}
                                text={t('ADDONS_EMPTY_TEXT')}
                                action={official !== null ? { label: t('ADDONS_SEE_OFFICIAL'), href: official, isMain: true } : null}
                                other={{ label: t('ADDONS_ADD_BY_LINK'), icon: 'link', onClick: () => setDialog({ is: 'link' }) }}
                            />
                        </div>
                        :
                        failed ?
                            <div className={styles['nothing']}>
                                <Moment title={t('DISCOVER_NO_ANSWER')} text={t('DISCOVER_NO_ANSWER_TEXT')} action={{ label: t('TRY_AGAIN'), onClick: reload }} />
                            </div>
                            :
                            <div className={styles['body']}>
                                {withDeck ? <Deck addon={lastShown.current} isMine={isMine} status={status} onKey={onKey} /> : null}
                                <div ref={listRef} className={styles['list']} aria-busy={addons === null} onKeyDown={onKeyDown}>{renderList()}</div>
                            </div>
                }
            </div>
            {dialog?.is === 'link' ? <AddByLink onAdd={setDetailsUrl} onClose={closeDialog} /> : null}
            {dialog?.is === 'share' ? <ShareAddon addon={dialog.addon} onClose={closeDialog} /> : null}
            {
                dialog?.is === 'remove' ?
                    <AskToRemove
                        title={t('ADDONS_REMOVE_ASK', { name: dialog.addon.manifest.name || dialog.addon.manifest.id })}
                        text={t('ADDONS_REMOVE_TEXT')}
                        onRemove={() => remove(dialog.addon)}
                        onClose={closeDialog}
                    />
                    :
                    null
            }
            {typeof detailsUrl === 'string' ? <AddonDetailsModal transportUrl={detailsUrl} onCloseRequest={() => setDetailsUrl(null)} /> : null}
        </MainNavBars>
    );
};

const AddonsFallback = () => <MainNavBars className={styles['addons-container']} route={'addons'} />;

export default withCoreSuspender(Addons, AddonsFallback);
