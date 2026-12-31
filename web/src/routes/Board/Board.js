// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const classnames = require('classnames');
const useTranslate = require('stremio/common/useTranslate');
const { default: useVisibleCatalogs } = require('stremio/common/useVisibleCatalogs');
const { useRouteActive } = require('stremio/common/useRouteFocused');
const { default: useSecondChance } = require('stremio/common/useSecondChance');
const { useProfiles } = require('stremio/common/useProfiles');
const { useStreamingServer, useNotifications, withCoreSuspender, useProfile } = require('stremio/common');
const { ContinueWatchingItem, LiveTvContinueWatchingItem, MainNavBars, MetaRow } = require('stremio/components');
const { useCustomInterface } = require('stremio/common/CustomInterface');
const { isOfFilms, isWithoutFilms, useFilmsProblem } = require('stremio/common/Films');
const { default: CatalogItem } = require('stremio/components/CatalogItem');
const { default: Moment } = require('stremio/components/Moment');
const useBoard = require('./useBoard');
const useContinueWatchingPreview = require('./useContinueWatchingPreview');
const { default: useLiveTvContinueWatching } = require('./useLiveTvContinueWatching');
const { default: Spotlight } = require('./Spotlight');
const { getSuggestions } = require('./Spotlight/suggestions');
const { default: useScrolledPast } = require('./Spotlight/useScrolledPast');
const styles = require('./styles');
const { default: StreamingServerWarning } = require('./StreamingServerWarning');

const THRESHOLD = 5;
// The lists that the suggestions come from while the person chose none for them.
const SUGGESTING_ROWS = 4;
// The row is the only place on Home for what was started, so it goes on much longer than the others.
const MOST_STARTED = 40;
const EMPTY = [];

const Board = () => {
    const t = useTranslate();
    const active = useRouteActive();
    const streamingServer = useStreamingServer();
    const continueWatchingPreview = useContinueWatchingPreview();
    const liveTvContinueWatching = useLiveTvContinueWatching();
    const [board, loadBoardRows, reloadBoard] = useBoard();
    const notifications = useNotifications();
    const profile = useProfile();
    const { currentProfile } = useProfiles();
    const { suggestions: showsSuggestions } = useCustomInterface();
    const liveTvCatalog = React.useMemo(() => ({
        items: (Array.isArray(liveTvContinueWatching.items) ? liveTvContinueWatching.items : EMPTY)
            .map((item) => ({ ...item, posterShape: 'landscape' })),
    }), [liveTvContinueWatching.items]);
    const continueItems = continueWatchingPreview.items ?? EMPTY;
    const continueCatalog = React.useMemo(() => ({
        items: continueItems,
        deepLinks: { library: continueWatchingPreview.deepLinks?.library ?? '#/continuewatching' },
    }), [continueItems, continueWatchingPreview.deepLinks?.library]);
    const spotlightItems = board.spotlight?.type === 'Ready' ? board.spotlight.content : EMPTY;
    const catalogs = board.catalogs ?? EMPTY;
    const spotlightLoading = board.spotlight?.type === 'Loading';
    const suggestions = React.useMemo(() => {
        // Nothing else is shown for a moment before the lists that were chosen for it are there.
        if (spotlightLoading) return EMPTY;
        const lists = catalogs.slice(0, SUGGESTING_ROWS).flatMap(({ content }) => content?.type === 'Ready' ? [content.content] : []);
        return getSuggestions(spotlightItems, lists, new Set(continueItems.map(({ _id }) => _id)));
    }, [spotlightLoading, spotlightItems, catalogs, continueItems]);
    const spotlightVisible = showsSuggestions && (
        suggestions.length > 0 || spotlightLoading ||
        catalogs.slice(0, SUGGESTING_ROWS).some(({ content }) => !content || content.type === 'Loading')
    );
    const boardCatalogsOffset =
        Number(spotlightVisible) +
        Number(continueItems.length > 0) +
        Number(liveTvCatalog.items.length > 0);
    const showStreamingServerWarning = streamingServer.settings?.type === 'Err' && (
        isNaN(profile.settings.streamingServerWarningDismissed.getTime()) ||
        profile.settings.streamingServerWarningDismissed.getTime() < Date.now()
    );
    const { catalogRows, scrollContainerRef, onScroll } = useVisibleCatalogs({
        catalogs,
        loadRange: loadBoardRows,
        leadingRows: boardCatalogsOffset,
        preloadRows: THRESHOLD,
    });
    // The rows without an answer that there is nothing in them.
    const firstWithoutFilms = catalogRows.find(({ catalog }) => isWithoutFilms(catalog))?.index ?? null;
    const filmsProblem = useFilmsProblem(firstWithoutFilms !== null);
    useSecondChance(board.spotlight?.type === 'Err' || catalogRows.some(({ catalog }) => catalog.content?.type === 'Err'), reloadBoard, filmsProblem === null);
    // One word about all of them, and not the same line under every title.
    const areFilmsAway = firstWithoutFilms !== null && catalogRows.every(({ catalog }) => !isOfFilms(catalog) || isWithoutFilms(catalog));
    const filmsMoment = filmsProblem ?? (areFilmsAway ? {
        title: t.string('FILMS_NOT_LOADED'),
        text: t.string('FILMS_NO_ANSWER_TEXT'),
        action: { label: t.string('TRY_AGAIN'), onClick: reloadBoard, isMain: true },
    } : null);
    const isEmpty = board.selected !== null && boardCatalogsOffset === 0 && catalogRows.length === 0;
    const canAddLists = currentProfile?.canManageAddons !== false;
    const spotlightSentinelRef = React.useRef(null);
    const scrolledPastSpotlight = useScrolledPast(spotlightSentinelRef, scrollContainerRef, spotlightVisible);

    return (
        <div className={styles['board-container']}>
            <MainNavBars className={styles['board-content-container']} route={'board'} wide={true}>
                <div className={styles['board-body']}>
                    {showStreamingServerWarning && <StreamingServerWarning className={styles['board-warning-container']} />}
                    <div ref={scrollContainerRef} className={classnames(styles['board-content'], { [styles['without-spotlight']]: !spotlightVisible })} data-cards={''} onScroll={onScroll}>
                        {spotlightVisible && (
                            <Spotlight items={suggestions} visible={active && !scrolledPastSpotlight} sentinelRef={spotlightSentinelRef} />
                        )}
                        {isEmpty && (
                            <div className={styles['nothing']}>
                                <Moment
                                    title={t.string('BOARD_EMPTY')}
                                    text={t.string(canAddLists ? 'DISCOVER_NO_LIST_TEXT' : 'USER_PROFILES_ADDONS_ACCESS_DENIED')}
                                    action={canAddLists ? { label: t.string('ADDONS'), href: '#/addons', isMain: true } : null}
                                />
                            </div>
                        )}
                        {continueItems.length > 0 && (
                            <MetaRow
                                className={styles['board-row']}
                                home={true}
                                peek={true}
                                title={t.string('BOARD_KEEP_WATCHING')}
                                catalog={continueCatalog}
                                itemComponent={ContinueWatchingItem}
                                withReels={true}
                                most={MOST_STARTED}
                                notifications={notifications}
                            />
                        )}
                        {liveTvCatalog.items.length > 0 && (
                            <MetaRow
                                className={classnames(styles['live-row'], 'animation-fade-in')}
                                title={t.string('BOARD_CONTINUE_WATCHING_LIVE')}
                                catalog={liveTvCatalog}
                                itemComponent={LiveTvContinueWatchingItem}
                                withReels={true}
                                notifications={notifications}
                            />
                        )}
                        {catalogRows.map(({ catalog, index }) => {
                            if (filmsMoment !== null && isWithoutFilms(catalog)) {
                                return index === firstWithoutFilms ? <div key={index} className={styles['nothing']}><Moment {...filmsMoment} /></div> : null;
                            }
                            switch (catalog.content?.type) {
                                case 'Ready':
                                    return (
                                        <MetaRow
                                            key={index}
                                            className={styles['board-row']}
                                            home={true}
                                            peek={true}
                                            catalog={catalog}
                                            itemComponent={CatalogItem}
                                            passCatalogItem={true}
                                        />
                                    );
                                case 'Err':
                                    return (
                                        <MetaRow key={index} className={styles['board-row']} catalog={catalog} home={true} failed={true} onRetry={reloadBoard} />
                                    );
                                default:
                                    return <MetaRow.Placeholder key={index} className={styles['board-row']} home={true} title={t.catalogTitle(catalog)} />;
                            }
                        })}
                    </div>
                </div>
            </MainNavBars>
        </div>
    );
};

const BoardFallback = () => (
    <div className={styles['board-container']}>
        <MainNavBars className={styles['board-content-container']} route={'board'} wide={true} />
    </div>
);

module.exports = withCoreSuspender(Board, BoardFallback);
