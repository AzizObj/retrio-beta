// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const ReactIs = require('react-is');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { Button } = require('stremio/components');
const CONSTANTS = require('stremio/common/CONSTANTS');
const useTranslate = require('stremio/common/useTranslate');
const MetaRowPlaceholder = require('./MetaRowPlaceholder');
const styles = require('./styles');

const MetaRow = ({ className, title, catalog, failed = false, onRetry, itemComponent, notifications, peek, home, passCatalogItem, withReels, most = CONSTANTS.CATALOG_PREVIEW_SIZE }) => {
    const t = useTranslate();
    const track = React.useRef(null);
    const [edges, setEdges] = React.useState({ start: false, end: false });

    const catalogTitle = title ?? t.catalogTitle(catalog);

    const items = React.useMemo(() => {
        // A list that did not come has the name of its problem there.
        const items = catalog?.items ?? catalog?.content?.content;
        return Array.isArray(items) ? items : [];
    }, [catalog]);

    // A title goes along with its card when its place changes. Some add-ons have the same one twice.
    const keys = React.useMemo(() => {
        const seen = new Map();
        return items.map(({ type, _id, id }) => {
            const key = `${type}/${_id ?? id}`;
            const before = seen.get(key) ?? 0;
            seen.set(key, before + 1);
            return before === 0 ? key : `${key}/${before}`;
        });
    }, [items]);

    const href = React.useMemo(() => {
        return catalog?.deepLinks?.discover ?? catalog?.deepLinks?.library;
    }, [catalog]);

    const updateEdges = React.useCallback(() => {
        if (!track.current) return;
        const { scrollWidth, clientWidth, scrollLeft } = track.current;
        const offset = Math.abs(scrollLeft);
        const start = offset > 1;
        const end = offset + clientWidth < scrollWidth - 1;
        setEdges((current) => current.start === start && current.end === end ? current : { start, end });
    }, []);
    React.useLayoutEffect(() => {
        const element = track.current;
        if (!home || !element) return;
        const observer = new ResizeObserver(updateEdges);
        observer.observe(element);
        if (element.firstElementChild) observer.observe(element.firstElementChild);
        updateEdges();
        return () => observer.disconnect();
    }, [home, items, updateEdges]);

    const move = (direction) => {
        const element = track.current;
        const rtl = getComputedStyle(element).direction === 'rtl';
        const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
            document.documentElement.dataset.uiMotion === 'off' ? 'instant' : 'smooth';
        element.scrollBy({ left: direction * (rtl ? -1 : 1) * element.clientWidth, behavior });
    };

    return (
        <div className={classnames(className, styles['meta-row-container'], { [styles['home-row']]: home, [styles['with-reels']]: withReels })}>
            <div className={styles['header-container']}>
                <div className={styles['title-container']}>
                    {
                        typeof catalogTitle === 'string' && catalogTitle.length > 0 ?
                            <h2 className={styles['title']} title={catalogTitle}>{catalogTitle}</h2>
                            :
                            null
                    }
                </div>
                {
                    href ?
                        <Button className={styles['see-all-container']} title={t.string('BUTTON_SEE_ALL')} href={href} tabIndex={home ? 0 : -1}>
                            <div className={styles['label']}>{t.string('BUTTON_SEE_ALL')}</div>
                            <Icon className={styles['icon']} name={'chevron-forward'} />
                        </Button>
                        :
                        null
                }
            </div>
            {
                failed ?
                    <div className={styles['message-container']}>
                        <div className={styles['message']}>{t.string('DISCOVER_NO_ANSWER')}</div>
                        {
                            typeof onRetry === 'function' ?
                                <Button className={styles['retry']} onClick={onRetry} activateOnSpace={true}>{t.string('TRY_AGAIN')}</Button>
                                :
                                null
                        }
                    </div>
                    :
                    <div className={styles['track-container']}>
                        <div className={styles['meta-items-container']} ref={track} onScroll={home ? updateEdges : undefined}>
                            {
                                ReactIs.isValidElementType(itemComponent) ?
                                    items.slice(0, most).map((item, index) => {
                                        return React.createElement(itemComponent, {
                                            ...item,
                                            key: home ? keys[index] : index,
                                            className: classnames(styles['meta-item'], styles['poster-shape-poster'], styles[`poster-shape-${item.posterShape}`]),
                                            notifications,
                                            // The item itself, for the card that opens over its poster.
                                            peek: peek ? item : undefined,
                                            ...(passCatalogItem && { catalogItem: item }),
                                        });
                                    })
                                    :
                                    null
                            }
                            {!home && Array(Math.max(0, CONSTANTS.CATALOG_PREVIEW_SIZE - items.length)).fill(null).map((_, index) => (
                                <div key={index} className={classnames(styles['meta-item'], styles['poster-shape-poster'])} />
                            ))}
                        </div>
                        {home && (edges.start || edges.end) && (
                            <>
                                <Button className={classnames(styles['scroll-key'], styles['scroll-start'])} aria-label={t.string('BUTTON_PREV')} aria-disabled={!edges.start} tabIndex={edges.start ? 0 : -1} activateOnSpace={true} onClick={() => edges.start && move(-1)}>
                                    <Icon name={'chevron-back'} />
                                </Button>
                                <Button className={classnames(styles['scroll-key'], styles['scroll-end'])} aria-label={t.string('BUTTON_NEXT')} aria-disabled={!edges.end} tabIndex={edges.end ? 0 : -1} activateOnSpace={true} onClick={() => edges.end && move(1)}>
                                    <Icon name={'chevron-forward'} />
                                </Button>
                            </>
                        )}
                    </div>
            }
        </div>
    );
};

const MemoMetaRow = React.memo(MetaRow);

MemoMetaRow.Placeholder = MetaRowPlaceholder;

MetaRow.propTypes = {
    className: PropTypes.string,
    title: PropTypes.string,
    // The list did not come.
    failed: PropTypes.bool,
    onRetry: PropTypes.func,
    catalog: PropTypes.shape({
        id: PropTypes.string,
        name: PropTypes.string,
        type: PropTypes.string,
        addon: PropTypes.shape({
            manifest: PropTypes.shape({
                id: PropTypes.string,
                name: PropTypes.string,
            }),
        }),
        content: PropTypes.shape({
            content: PropTypes.oneOfType([
                PropTypes.string,
                PropTypes.arrayOf(PropTypes.shape({
                    posterShape: PropTypes.string,
                })),
            ]),
        }),
        items: PropTypes.arrayOf(PropTypes.shape({
            posterShape: PropTypes.string,
        })),
        deepLinks: PropTypes.shape({
            discover: PropTypes.string,
            library: PropTypes.string,
        }),
    }),
    itemComponent: PropTypes.elementType,
    notifications: PropTypes.object,
    peek: PropTypes.bool,
    home: PropTypes.bool,
    passCatalogItem: PropTypes.bool,
    // Its titles were started, so their labels need room for the reel.
    withReels: PropTypes.bool,
    // How many cards the row has room for.
    most: PropTypes.number,
    openCustomize: PropTypes.func,
    ctx: PropTypes.object,
};

module.exports = MemoMetaRow;
