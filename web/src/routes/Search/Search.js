// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const useTranslate = require('stremio/common/useTranslate');
const { isWithoutFilms, useFilmsProblem } = require('stremio/common/Films');
const { default: useVisibleCatalogs } = require('stremio/common/useVisibleCatalogs');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { useMediaQuery, withCoreSuspender } = require('stremio/common');
const screenSizes = require('stremio/common/screen-sizes.less');
const { Image, MainNavBars, MetaItem, MetaRow } = require('stremio/components');
const { default: Moment } = require('stremio/components/Moment');
const { default: Find } = require('./Find');
const useSearch = require('./useSearch');
const { default: useSearchAgain } = require('./useSearchAgain');
const styles = require('./styles');
const { useSearchParams } = require('react-router-dom');

const NO_CATALOGS = [];

const Search = () => {
    const [queryParams] = useSearchParams();
    const isMobile = useMediaQuery(`(max-width: ${screenSizes.xxsmall})`);
    const [search, loadSearchRows, reload] = useSearch(queryParams);
    const query = React.useMemo(() => {
        return search.selected !== null ?
            search.selected.extra.reduceRight((query, [name, value]) => {
                if (name === 'search') {
                    return value;
                }

                return query;
            }, null)
            :
            null;
    }, [search.selected]);

    if (isMobile) {
        return <SearchRows search={search} query={query} loadRange={loadSearchRows} onReload={reload} />;
    }

    return (
        <MainNavBars className={styles['search-container']} route={'search'} ownSearch={true}>
            <Find query={query} catalogs={search.catalogs ?? NO_CATALOGS} loadRange={loadSearchRows} onReload={reload} />
        </MainNavBars>
    );
};

// On a phone each list has its own row.
const SearchRows = ({ search, query, loadRange, onReload }) => {
    const t = useTranslate();
    const { catalogRows, scrollContainerRef, onScroll } = useVisibleCatalogs({
        catalogs: search.catalogs,
        loadRange,
    });
    const firstWithoutFilms = catalogRows.find(({ catalog }) => isWithoutFilms(catalog))?.index ?? null;
    const filmsProblem = useFilmsProblem(firstWithoutFilms !== null);
    useSearchAgain(search.catalogs ?? NO_CATALOGS, onReload, filmsProblem !== null);
    return (
        <MainNavBars className={styles['search-container']} route={'search'} query={query}>
            <div ref={scrollContainerRef} className={styles['search-content']} onScroll={onScroll}>
                {
                    query === null ?
                        <div className={classnames(styles['search-hints-wrapper'])}>
                            <div className={classnames(styles['search-hints-title-container'], 'animation-fade-in')}>
                                <div className={styles['search-hints-title']}>{t.string('SEARCH_ANYTHING')}</div>
                            </div>
                            <div className={classnames(styles['search-hints-container'], 'animation-fade-in')}>
                                <div className={styles['search-hint-container']}>
                                    <Icon className={styles['icon']} name={'trailer'} />
                                    <div className={styles['label']}>{t.string('SEARCH_CATEGORIES')}</div>
                                </div>
                                <div className={styles['search-hint-container']}>
                                    <Icon className={styles['icon']} name={'actors'} />
                                    <div className={styles['label']}>{t.string('SEARCH_PERSONS')}</div>
                                </div>
                                <div className={styles['search-hint-container']}>
                                    <Icon className={styles['icon']} name={'link'} />
                                    <div className={styles['label']}>{t.string('SEARCH_PROTOCOLS')}</div>
                                </div>
                                <div className={styles['search-hint-container']}>
                                    <Icon className={styles['icon']} name={'imdb-outline'} />
                                    <div className={styles['label']}>{t.string('SEARCH_TYPES')}</div>
                                </div>
                            </div>
                        </div>
                        :
                        search.catalogs.length === 0 ?
                            <div className={styles['message-container']}>
                                <Image
                                    className={styles['image']}
                                    src={require('stremio/components/Moment/art/looking.svg')}
                                    alt={' '}
                                />
                                <div className={styles['message-label']}>{ t.string('STREMIO_TV_SEARCH_NO_ADDONS') }</div>
                            </div>
                            :
                            catalogRows.map(({ catalog, index }) => {
                                if (filmsProblem !== null && isWithoutFilms(catalog)) {
                                    return index === firstWithoutFilms ? <div key={index} className={styles['message-container']}><Moment {...filmsProblem} /></div> : null;
                                }
                                switch (catalog.content?.type) {
                                    case 'Ready': {
                                        if (catalog.content.content.length === 0) return null;
                                        return (
                                            <MetaRow
                                                key={index}
                                                className={classnames(styles['search-row'], styles[`search-row-${catalog.content.content[0].posterShape}`], 'animation-fade-in')}
                                                catalog={catalog}
                                                itemComponent={MetaItem}
                                                peek={true}
                                            />
                                        );
                                    }
                                    case 'Err': {
                                        if (catalog.content.content !== 'EmptyContent') {
                                            return (
                                                <MetaRow
                                                    key={index}
                                                    className={classnames(styles['search-row'], 'animation-fade-in')}
                                                    catalog={catalog}
                                                    failed={true}
                                                />
                                            );
                                        }
                                        return null;
                                    }
                                    default: {
                                        return (
                                            <MetaRow.Placeholder
                                                key={index}
                                                className={classnames(styles['search-row'], styles['search-row-poster'], 'animation-fade-in')}
                                                catalog={catalog}
                                                title={t.catalogTitle(catalog)}
                                            />
                                        );
                                    }
                                }
                            })
                }
            </div>
        </MainNavBars>
    );
};

SearchRows.propTypes = {
    onReload: PropTypes.func,
    search: PropTypes.object.isRequired,
    query: PropTypes.string,
    loadRange: PropTypes.func.isRequired,
};

const SearchFallback = () => {
    const [queryParams] = useSearchParams();
    const isMobile = useMediaQuery(`(max-width: ${screenSizes.xxsmall})`);
    return <MainNavBars className={styles['search-container']} route={'search'} query={queryParams.get('search') ?? queryParams.get('query')} ownSearch={!isMobile} />;
};

module.exports = withCoreSuspender(Search, SearchFallback);
