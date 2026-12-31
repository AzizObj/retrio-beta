// Copyright (C) 2017-2024 Smart code 203358507

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { withCoreSuspender } from 'stremio/common';
import { pauseDownload, refreshDownloads, removeDownload, renewDownload, resumeDownload, useDownloads, usePlayerLinks, type Download } from 'stremio/common/Downloads';
import { getOwnName, useName, useNamesVersion } from 'stremio/common/Films';
import useCutText from 'stremio/common/useCutText';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { MainNavBars, SearchBar, SegmentedControl } from 'stremio/components';
import AskToRemove from 'stremio/components/AskToRemove';
import Moment from 'stremio/components/Moment';
import Closed from './Closed';
import { Coming, Ready } from './Cover';
import describe, { chooseShown, type Shown } from './describe';
import Recording from './Recording';
import styles from './Downloads.less';

type Which = 'all' | 'running' | 'ready';

const NOTHING: Download[] = [];

// While something comes, the page shows how far it is.
const EVERY = 1000;

// By either name, whichever of them is shown.
const matches = (search: string) => ({ film }: Shown) => [film.name, getOwnName(film.id)].some((name) => name?.toLowerCase().includes(search));

const Downloads = () => {
    const { t } = useTranslation();
    const { base, films } = useDownloads() ?? { base: null, films: NOTHING };
    const players = usePlayerLinks(films);

    const isActive = useRouteActive();
    const isComing = films.some(({ state }) => state === 'waiting' || state === 'running');
    useEffect(() => {
        if (!isActive) return;
        refreshDownloads();
        if (!isComing) return;
        const interval = setInterval(refreshDownloads, EVERY);
        return () => clearInterval(interval);
    }, [isActive, isComing]);

    const [which, setWhich] = useState<Which>('all');
    const [search, setSearch] = useState('');
    const [chosen, setChosen] = useState<string | null>(null);
    const [toRemove, setToRemove] = useState<Shown | null>(null);
    const nameToRemove = useName(toRemove?.film);
    const namesVersion = useNamesVersion();
    const closeDialog = useCallback(() => setToRemove(null), []);

    const all = useMemo(() => {
        return base !== null ? films.map((download) => describe(download, base, players[download.id] ?? null)) : [];
    }, [base, films, players]);
    const found = useMemo(() => {
        const word = search.trim().toLowerCase();
        return all.filter((download) => which === 'all' || (which === 'ready') === (download.state === 'ready')).filter(word !== '' ? matches(word) : () => true);
    }, [all, which, search, namesVersion]);
    const recorded = chooseShown(found, chosen);
    const others = found.filter((download) => download !== recorded && download.state !== 'ready');
    const ready = found.filter(({ state }) => state === 'ready');

    const title = t('DOWNLOADS_PAGE');
    const titleRef = useCutText<HTMLHeadingElement>(title);

    const renderBody = () => {
        if (base === null) return <div className={styles['nothing']}><Closed /></div>;
        if (all.length === 0) {
            return (
                <div className={styles['nothing']}>
                    <Moment art={'line'} title={t('DOWNLOADS_EMPTY')} text={t('DOWNLOADS_EMPTY_TEXT')} action={{ label: t('DOWNLOADS_FIND'), href: '#/discover', isMain: true }} />
                </div>
            );
        }
        if (found.length === 0) return <p className={styles['no-match']}>{t('DOWNLOADS_NO_MATCH')}</p>;

        return (
            <div className={styles['body']}>
                {
                    recorded !== null ?
                        <div className={styles['stage']}>
                            <Recording download={recorded} onPause={pauseDownload} onResume={resumeDownload} onRetry={renewDownload} onRemove={setToRemove} />
                            {
                                others.length > 0 ?
                                    <section className={styles['also']}>
                                        <h2 className={styles['also-title']}>{t('DOWNLOADS_ALSO')}</h2>
                                        <div className={styles['row']}>
                                            {others.map((download) => <Coming key={download.id} download={download} onChoose={setChosen} />)}
                                        </div>
                                    </section>
                                    :
                                    null
                            }
                        </div>
                        :
                        null
                }
                {recorded !== null && ready.length > 0 ? <h2 className={styles['ready-title']}>{t('DOWNLOADS_TO_WATCH')}</h2> : null}
                {
                    ready.length > 0 ?
                        <div className={classNames(styles['shelf'], { [styles['large']]: recorded === null })}>
                            {ready.map((download) => <Ready key={download.id} download={download} onRemove={setToRemove} />)}
                        </div>
                        :
                        null
                }
            </div>
        );
    };

    return (
        <MainNavBars className={styles['downloads-container']} route={'downloads'}>
            <div className={classNames(styles['downloads'], 'animation-fade-in')}>
                <header className={styles['head']}>
                    <h1 ref={titleRef} className={styles['page-title']}>{title}</h1>
                    {
                        base !== null ?
                            <React.Fragment>
                                <SegmentedControl
                                    options={[
                                        { value: 'all', label: t('DOWNLOADS_ALL') },
                                        { value: 'running', label: t('DOWNLOADS_RUNNING') },
                                        { value: 'ready', label: t('DOWNLOADS_READY') },
                                    ]}
                                    value={which}
                                    ariaLabel={t('DOWNLOADS_WHICH')}
                                    onSelect={(value) => setWhich(value as Which)}
                                />
                                <SearchBar className={styles['search']} title={t('DOWNLOADS_SEARCH')} value={search} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setSearch(event.currentTarget.value)} />
                            </React.Fragment>
                            :
                            null
                    }
                </header>
                {renderBody()}
            </div>
            {
                toRemove !== null ?
                    <AskToRemove
                        title={t('DOWNLOADS_REMOVE_ASK', { name: nameToRemove })}
                        text={t('DOWNLOADS_REMOVE_TEXT')}
                        onRemove={() => removeDownload(toRemove.id)}
                        onClose={closeDialog}
                    />
                    :
                    null
            }
        </MainNavBars>
    );
};

export default withCoreSuspender(Downloads);
