// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import CatalogItem from 'stremio/components/CatalogItem';
import Moment from 'stremio/components/Moment';
import MultiselectMenu from 'stremio/components/MultiselectMenu';
import SegmentedControl from 'stremio/components/SegmentedControl';
import TitleWindow, { TitleDetails, usePreparedNeighbours, useTitle } from 'stremio/components/TitleWindow';
import CONSTANTS from 'stremio/common/CONSTANTS';
import { isWithoutFilms, useFilmsProblem } from 'stremio/common/Films';
import useMediaQuery from 'stremio/common/useMediaQuery';
import useNextPage from 'stremio/common/useNextPage';
import useRest from 'stremio/common/useRest';
import screenSizes from 'stremio/common/screen-sizes.less';
import styles from './Browse.less';

const BEFORE_THE_END = 400;
// More types than this do not fit beside the lists.
const SHOWN_TYPES = 4;
const EMPTY = 'EmptyContent';

type SelectInput = {
    id: string,
    label: string,
    title: string | (() => string),
    active?: boolean,
    options: (MultiselectMenuOption & { default?: boolean })[],
    value?: string,
    onSelect: (value: string) => void,
};

type Props = {
    discover: Discover,
    // The type, the list, and then what the list can be narrowed by.
    inputs: SelectInput[],
    hasNextPage: boolean,
    loadNextPage: () => void,
    onReload: () => void,
    onOpenFilters: () => void,
    onInstall: () => void,
};

const Chosen = ({ item }: { item: MetaItemPreviewCatalogsWithExtra }) => {
    const full = useTitle(item);

    return (
        <TitleWindow className={styles['window']} background={full.background} poster={full.poster}>
            <TitleDetails item={full} />
        </TitleWindow>
    );
};

// Going through a list on a wide window: the posters on one side, and the one that is rested on fills the other.
const Browse = ({ discover, inputs, hasNextPage, loadNextPage, onReload, onOpenFilters, onInstall }: Props) => {
    const { t } = useTranslation();
    const withWindow = useMediaQuery(`(min-width: ${parseInt(screenSizes.xsmall) + 1}px)`);
    const [chosen, setChosen] = useState(0);
    const { point, leave } = useRest(setChosen);
    const postersRef = useRef<HTMLDivElement>(null);
    const shownRef = useRef<MetaItemPreviewCatalogsWithExtra | null>(null);

    const [type, list, ...extras] = inputs;
    const [narrowBy, ...hidden] = extras;
    const content = discover.catalog?.content ?? null;
    const items = content?.type === 'Ready' ? content.content as MetaItemPreviewCatalogsWithExtra[] : null;
    const loading = content?.type === 'Loading';
    const empty = items?.length === 0 || (content?.type === 'Err' && (content.content as unknown) === EMPTY);
    const missing = discover.catalog !== null && !discover.catalog.installed;
    const filmsProblem = useFilmsProblem(isWithoutFilms({ ...discover.catalog, request: discover.selected?.request }));

    // The window keeps the last title while the next list is on its way.
    if (items !== null && items.length > 0) shownRef.current = items[chosen] ?? items[0];
    else if (!loading) shownRef.current = null;
    const shown = shownRef.current;
    usePreparedNeighbours(withWindow ? items : null, chosen);

    useEffect(() => {
        leave();
        setChosen(0);
        postersRef.current?.scrollTo(0, 0);
    }, [discover.selected, leave]);

    const count = items?.length ?? 0;
    const onScroll = useNextPage(postersRef, { list: discover.selected, count, hasNextPage, loadNextPage, before: BEFORE_THE_END });

    const onPoint = useCallback((key: string) => point(Number(key)), [point]);

    const renderMoment = () => {
        if (discover.catalog === null) {
            return <Moment title={t('NO_CATALOG_SELECTED')} text={t('DISCOVER_NO_LIST_TEXT')} action={{ label: t('ADDONS'), href: '#/addons' }} />;
        }

        if (missing) {
            return <Moment title={t('DISCOVER_NEEDS_ADDON')} text={t('DISCOVER_NEEDS_ADDON_TEXT')} action={{ label: t('ADDON_INSTALL'), onClick: onInstall }} />;
        }

        if (filmsProblem !== null) return <Moment {...filmsProblem} />;

        if (!empty) {
            return <Moment title={t('DISCOVER_NO_ANSWER')} text={t('DISCOVER_NO_ANSWER_TEXT')} action={{ label: t('TRY_AGAIN'), onClick: onReload }} />;
        }

        const narrowed = extras.find((input) => input.active);
        const all = narrowed?.options.find((option) => option.default);
        if (narrowed && all) {
            return <Moment title={t('DISCOVER_EMPTY')} text={t('DISCOVER_EMPTY_CHOICE')} action={{ label: t('DISCOVER_SHOW_ALL'), onClick: () => narrowed.onSelect(all.value as string) }} />;
        }

        const other = list.options.find(({ value }) => value !== list.value);
        return (
            <Moment
                title={t('DISCOVER_EMPTY')}
                text={t('DISCOVER_EMPTY_LIST')}
                action={other ? { label: t('DISCOVER_SHOW_LIST', { name: other.label }), onClick: () => list.onSelect(other.value as string) } : null}
            />
        );
    };

    const withMoment = !loading && count === 0;

    return (
        <div className={classNames(styles['browse'], { [styles['with-window']]: withWindow && !withMoment })}>
            {withWindow && !withMoment ? shown !== null ? <Chosen item={shown} /> : <TitleWindow className={styles['window']} /> : null}
            <div className={styles['side']}>
                <div className={styles['head']}>
                    {withMoment || !withWindow ? <h1 className={styles['page-title']}>{t('DISCOVER_PAGE')}</h1> : null}
                    {
                        type.options.length > SHOWN_TYPES ?
                            <MultiselectMenu className={classNames(styles['select'], styles['type'])} title={type.title} options={type.options} value={type.value} onSelect={type.onSelect} />
                            :
                            <SegmentedControl
                                className={styles['type']}
                                options={type.options.map(({ value, label }) => ({ value: String(value), label }))}
                                value={type.value ?? null}
                                ariaLabel={type.label}
                                onSelect={type.onSelect}
                            />
                    }
                    <MultiselectMenu className={styles['select']} title={list.title} options={list.options} value={list.value} onSelect={list.onSelect} />
                    {narrowBy ? <MultiselectMenu className={styles['select']} title={narrowBy.title} options={narrowBy.options} value={narrowBy.value} onSelect={narrowBy.onSelect} /> : null}
                    {
                        hidden.length > 0 ?
                            <Button className={styles['filters']} title={t('ALL_FILTERS')} aria-label={t('FILTERS')} aria-haspopup={'dialog'} activateOnSpace={true} onClick={onOpenFilters}>
                                <Icon className={styles['icon']} name={'filters'} />
                                {hidden.some(({ active }) => active) ? <span className={styles['dot']} /> : null}
                            </Button>
                            :
                            null
                    }
                </div>
                {
                    missing && count > 0 ?
                        <div className={styles['missing']}>
                            <span className={styles['label']}>{t('DISCOVER_NEEDS_ADDON')}</span>
                            <Button className={styles['install']} activateOnSpace={true} onClick={onInstall}>{t('ADDON_INSTALL')}</Button>
                        </div>
                        :
                        null
                }
                {
                    withMoment ?
                        <div className={styles['nothing']}>{renderMoment()}</div>
                        :
                        <div ref={postersRef} className={styles['posters']} data-cards={''} onScroll={onScroll}>
                            {
                                items === null ?
                                    Array(CONSTANTS.CATALOG_PREVIEW_SIZE).fill(null).map((_, index) => (
                                        <div key={index} className={styles['block']} />
                                    ))
                                    :
                                    items.map((item, index) => (
                                        <CatalogItem
                                            key={index}
                                            catalogItem={item}
                                            itemKey={String(index)}
                                            chosen={withWindow && index === chosen}
                                            onPoint={onPoint}
                                            onPointLeave={leave}
                                        />
                                    ))
                            }
                        </div>
                }
            </div>
        </div>
    );
};

export default Browse;
