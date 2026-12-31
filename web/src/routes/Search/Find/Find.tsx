// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import CatalogItem from 'stremio/components/CatalogItem';
import Moment from 'stremio/components/Moment';
import TitleWindow, { TitleDetails, usePreparedNeighbours, useTitle } from 'stremio/components/TitleWindow';
import useLocalSearch from 'stremio/components/NavBar/HorizontalNavBar/SearchBar/useLocalSearch';
import useSearchHistory from 'stremio/components/NavBar/HorizontalNavBar/SearchBar/useSearchHistory';
import { useNavigateWithOrigin } from 'stremio-router';
import { useTranslate } from 'stremio/common';
import CONSTANTS from 'stremio/common/CONSTANTS';
import { isWithoutFilms, useFilmsProblem } from 'stremio/common/Films';
import { formatYears } from 'stremio/common/format';
import getMetaDetailsHref from 'stremio/common/getMetaDetailsHref';
import useMediaQuery from 'stremio/common/useMediaQuery';
import useRest from 'stremio/common/useRest';
import screenSizes from 'stremio/common/screen-sizes.less';
import useSearchAgain from '../useSearchAgain';
import closeWords from './closeWords';
import lastSearches from './lastSearches';
import Suggestions from './Suggestions';
import useAnswers from './useAnswers';
import useField from './useField';
import styles from './Find.less';

const SHOWN_SEARCHES = 8;

const HINTS = [
    { icon: 'trailer', label: 'SEARCH_CATEGORIES' },
    { icon: 'actors', label: 'SEARCH_PERSONS' },
    { icon: 'link', label: 'SEARCH_PROTOCOLS' },
    { icon: 'star', label: 'SEARCH_TYPES' },
];

type Props = {
    // The word that the page is about. The answers may still be the ones of the word before.
    query: string | null,
    catalogs: CatalogWithExtra[],
    loadRange: (range: { start: number, end: number }) => void,
    onReload: () => void,
};

type FilmsMoment = { title: string, text: string, action: { label: string, href?: string, onClick?: () => void } };

const Chosen = ({ item }: { item: MetaItemPreviewCatalogsWithExtra }) => {
    const full = useTitle(item);

    return (
        <TitleWindow className={styles['window']} background={full.background} poster={full.poster}>
            <TitleDetails item={full} />
        </TitleWindow>
    );
};

// Looking for a title on a wide window: the field and a wall of what was found on one side, the chosen one fills the other.
const Find = ({ query, catalogs, loadRange, onReload }: Props) => {
    const { t } = useTranslation();
    const { stringWithPrefix } = useTranslate();
    const { navigateWithOrigin } = useNavigateWithOrigin();
    const withWindow = useMediaQuery(`(min-width: ${parseInt(screenSizes.xsmall) + 1}px)`);
    const listRef = useRef<HTMLDivElement>(null);
    const { inputRef, text, onChange, onPaste, onClear, onChoose, submit } = useField();
    const history = useSearchHistory();
    const { items: known, search: searchKnown } = useLocalSearch();

    // The one that the person went to. Until then it is the first of the list.
    const [gone, setGone] = useState<{ query: string | null, key: string } | null>(null);
    const moved = gone !== null && gone.query === query;
    // The same word looked for once more starts at the first result again.
    if (gone !== null && !moved) setGone(null);
    const { results, old, nothing, failed } = useAnswers(query, catalogs, loadRange, moved);
    // The answers to the word before say nothing about this one.
    const withoutFilms = !old && catalogs.some(isWithoutFilms);
    const filmsProblem = useFilmsProblem(withoutFilms);
    useSearchAgain(old ? [] : catalogs, onReload, filmsProblem !== null);
    const filmsMoment: FilmsMoment = filmsProblem ?? { title: t('FILMS_NO_ANSWER'), text: t('FILMS_NO_ANSWER_TEXT'), action: { label: t('TRY_AGAIN'), onClick: onReload } };
    const found = moved ? results.findIndex(({ key }) => key === gone.key) : 0;
    const chosen = Math.max(0, found);
    const current = results[chosen] ?? null;
    const items = useMemo(() => results.map(({ item }) => item), [results]);
    usePreparedNeighbours(withWindow ? items : null, chosen);

    const goTo = useCallback((key: string) => setGone({ query, key }), [query]);
    const { point, leave } = useRest(goTo);
    // The focus is there already, so a pointer that rested before it does not take the page back.
    const onPoint = useCallback((key: string, focused: boolean) => {
        // The answers to the word before are still there, and say nothing about this one.
        if (old) return;
        if (focused) {
            leave();
            goTo(key);
        } else point(key);
    }, [old, leave, goTo, point]);

    const word = text.trim();
    useEffect(() => {
        searchKnown(word);
    }, [word, searchKnown]);

    useEffect(() => {
        leave();
        listRef.current?.scrollTo(0, 0);
    }, [query, leave]);

    // The button goes away with the words, so the person is put back in the field.
    const onForget = () => {
        history.clear();
        inputRef.current?.focus();
    };

    const searches = useMemo(() => lastSearches(history.items ?? []), [history.items]);
    const shownSearches = searches.slice(0, SHOWN_SEARCHES);
    const suggestions = useMemo(() => {
        if (word === '') return [];
        const typed = word.toLocaleLowerCase();
        const words = [
            ...searches.map(({ query }) => query).filter((query) => query.toLocaleLowerCase().includes(typed)),
            ...(known ?? []).map(({ query }) => query),
        ];
        const taken = new Set([typed]);
        return words.filter((query) => {
            const written = query.toLocaleLowerCase();
            return !taken.has(written) && taken.add(written);
        });
    }, [word, searches, known]);

    const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Escape' && text !== '') {
            event.preventDefault();
            event.stopPropagation();
            onClear();
        } else if (event.key === 'Enter') {
            event.preventDefault();
            const href = current !== null && !old && word === query ? getMetaDetailsHref(current.item.deepLinks) ?? current.item.deepLinks.player : null;
            if (href) navigateWithOrigin(href);
            else submit();
        } else if (event.key === 'ArrowDown' && results.length > 0 && !old) {
            // From there the arrows go from poster to poster, and back up to this field.
            event.preventDefault();
            listRef.current?.querySelector<HTMLElement>(`[data-index="${chosen}"]`)?.focus();
        }
    };

    const noAddons = query !== null && catalogs.length === 0;
    const withMoment = noAddons || nothing;
    const close = nothing ? closeWords(query ?? '', [...searches.map(({ query }) => query), ...(known ?? []).map(({ query }) => query)]) : [];

    const renderMoment = () => {
        if (noAddons) {
            return <Moment title={t('SEARCH_NO_ADDON')} text={t('STREMIO_TV_SEARCH_NO_ADDONS')} action={{ label: t('ADDONS'), href: '#/addons' }} />;
        }

        if (failed && filmsProblem === null) {
            return <Moment title={t('SEARCH_NO_ANSWER')} text={t('SEARCH_NO_ANSWER_TEXT')} action={{ label: t('TRY_AGAIN'), onClick: onReload }} />;
        }

        if (withoutFilms) return <Moment {...filmsMoment} />;

        return (
            <Moment title={t('DISCOVER_EMPTY')} text={t('SEARCH_NOTHING', { word: query })}>
                {
                    close.length > 0 ?
                        <div className={styles['close-words']}>
                            {close.map((query) => <Button key={query} className={styles['close-word']} activateOnSpace={true} onClick={() => onChoose(query)}>{query}</Button>)}
                        </div>
                        :
                        null
                }
            </Moment>
        );
    };

    return (
        <div className={classNames(styles['find'], { [styles['with-window']]: withWindow && !withMoment, [styles['with-moment']]: withMoment })}>
            {
                withWindow && !withMoment ?
                    query !== null && current !== null ?
                        <Chosen item={current.item} />
                        :
                        <TitleWindow className={styles['window']}>
                            {
                                query === null ?
                                    <div className={styles['hints']}>
                                        <h1 className={styles['hints-title']}>{t('SEARCH_ANYTHING')}</h1>
                                        {HINTS.map(({ icon, label }) => (
                                            <div key={label} className={styles['hint']}>
                                                <Icon className={styles['icon']} name={icon} />
                                                {t(label)}
                                            </div>
                                        ))}
                                    </div>
                                    :
                                    null
                            }
                        </TitleWindow>
                    :
                    null
            }
            <div className={styles['side']}>
                <div className={styles['field']} onClick={() => inputRef.current?.focus()}>
                    <Icon className={styles['icon']} name={'search'} />
                    <input
                        ref={inputRef}
                        className={styles['input']}
                        type={'text'}
                        role={'searchbox'}
                        // The gamepad only knows what says that it can be gone to.
                        tabIndex={0}
                        aria-controls={query !== null && !withMoment ? 'search-results' : undefined}
                        aria-label={t('SEARCH')}
                        placeholder={t('SEARCH_PLACE')}
                        autoComplete={'off'}
                        autoCorrect={'off'}
                        autoCapitalize={'off'}
                        spellCheck={false}
                        value={text}
                        onChange={onChange}
                        onPaste={onPaste}
                        onKeyDown={onKeyDown}
                    />
                    {
                        text !== '' ?
                            <Button className={styles['clear']} aria-label={t('CLEAR')} activateOnSpace={true} onClick={onClear}>
                                <Icon className={styles['icon']} name={'close'} />
                            </Button>
                            :
                            null
                    }
                </div>
                {noAddons ? null : <Suggestions words={suggestions} onChoose={onChoose} />}
                {
                    withMoment ?
                        <div className={styles['nothing']}>{renderMoment()}</div>
                        :
                        <React.Fragment>
                            {
                                query === null ?
                                    <div className={styles['list']}>
                                        {
                                            searches.length > 0 ?
                                                <div className={styles['searches']} style={{ '--lines': shownSearches.length } as React.CSSProperties}>
                                                    {shownSearches.map(({ query }) => (
                                                        <Button key={query} className={styles['last-search']} activateOnSpace={true} onClick={() => onChoose(query)}>
                                                            <Icon className={styles['icon']} name={'clock'} />
                                                            <span className={styles['label']} dir={'auto'}>{query}</span>
                                                        </Button>
                                                    ))}
                                                    <Button className={styles['clear-searches']} activateOnSpace={true} onClick={onForget}>{t('SEARCH_FORGET')}</Button>
                                                </div>
                                                :
                                                null
                                        }
                                    </div>
                                    :
                                    <React.Fragment>
                                        {
                                            // The others found something, and nobody would know that the films are missing.
                                            withoutFilms ?
                                                <div className={styles['without-films']} role={'status'}>
                                                    <span className={styles['label']}>{filmsMoment.title}</span>
                                                    <Button className={styles['key']} href={filmsMoment.action.href} activateOnSpace={!filmsMoment.action.href} onClick={filmsMoment.action.onClick}>
                                                        {filmsMoment.action.label}
                                                    </Button>
                                                </div>
                                                :
                                                null
                                        }
                                        <div
                                            ref={listRef}
                                            id={'search-results'}
                                            className={classNames(styles['posters'], { [styles['old']]: old })}
                                            data-cards={''}
                                            aria-label={t('SEARCH')}
                                            aria-busy={old}
                                        >
                                            {
                                                results.length === 0 ?
                                                    Array(CONSTANTS.CATALOG_PREVIEW_SIZE).fill(null).map((_, index) => <div key={index} className={styles['block']} />)
                                                    :
                                                    results.map(({ key, item, heading }, index) => (
                                                        <React.Fragment key={key}>
                                                            {heading !== null ? <h2 className={styles['heading']}>{heading}</h2> : null}
                                                            <CatalogItem
                                                                catalogItem={item}
                                                                data-index={index}
                                                                itemKey={key}
                                                                // Many titles have the same name, and the line under it tells them apart.
                                                                named={true}
                                                                caption={[stringWithPrefix(item.type, 'TYPE_'), formatYears(item.releaseInfo, item.released)].filter(Boolean).join(t('LIST_COMMA'))}
                                                                chosen={withWindow && index === chosen}
                                                                onPoint={onPoint}
                                                                onPointLeave={leave}
                                                            />
                                                        </React.Fragment>
                                                    ))
                                            }
                                        </div>
                                    </React.Fragment>
                            }
                        </React.Fragment>
                }
            </div>
        </div>
    );
};

export default Find;
