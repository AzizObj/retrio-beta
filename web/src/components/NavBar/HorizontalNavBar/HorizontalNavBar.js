// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useGoBack, useNavigateWithOrigin } = require('stremio-router');
const { useLocation } = require('react-router');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { useTranslation } = require('react-i18next');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { default: Button } = require('stremio/components/Button');
const { useHorizontalNavGamepadNavigation } = require('stremio/services/GamepadNavigation');
const FrameRail = require('../FrameRail');
const { default: FullscreenKey } = require('../FullscreenKey');
const { getRailRoute } = FrameRail;
const SearchBar = require('./SearchBar');
const styles = require('./styles');

const HeaderGamepadControls = ({ id, onBack }) => {
    useHorizontalNavGamepadNavigation(id, onBack);
    return null;
};

HeaderGamepadControls.propTypes = {
    id: PropTypes.string.isRequired,
    onBack: PropTypes.func,
};

const HorizontalNavBar = React.memo(({ className, route, query, title, backButton, searchBar, navMenu, hidden, originPath, onBackButtonClick, hdrInfo, pageHead }) => {
    const { t } = useTranslation();
    const { pathname } = useLocation();
    const { getStoredOrigin } = useNavigateWithOrigin();
    const goBack = useGoBack(originPath);
    const origin = originPath ?? getStoredOrigin('/');
    const railRoute = getRailRoute(origin);
    const framed = navMenu && !hidden && !pageHead;
    const back = onBackButtonClick || goBack;
    if (hidden) return null;

    return (
        <nav className={classnames(className, styles['page-head'], { [styles['framed']]: framed })}>
            {!pageHead && <HeaderGamepadControls id={route || className || 'page-head'} onBack={backButton || onBackButtonClick ? back : undefined} />}
            {framed && <FrameRail className={styles['rail']} route={pathname === origin ? undefined : railRoute} />}
            {framed && <FullscreenKey />}
            {backButton && (
                <Button className={styles['back']} aria-label={t('BACK')} onClick={back} activateOnSpace={true}>
                    <Icon className={styles['icon']} name={'chevron-back'} />
                </Button>
            )}
            {title && <h2 className={styles['title']} dir={'auto'}>{title}</h2>}
            {searchBar && <SearchBar className={styles['search-bar']} query={query} active={route === 'search'} />}
            {hdrInfo && (hdrInfo.gamma === 'pq' || hdrInfo.gamma === 'hlg') && (
                <div className={styles['hdr-indicator']} title={hdrInfo.gamma === 'pq' ? 'HDR10' : 'HLG'}>
                    <Icon className={styles['icon']} name={'hdr'} />
                </div>
            )}
        </nav>
    );
});

HorizontalNavBar.displayName = 'HorizontalNavBar';

HorizontalNavBar.propTypes = {
    className: PropTypes.string,
    route: PropTypes.string,
    query: PropTypes.string,
    title: PropTypes.string,
    backButton: PropTypes.bool,
    searchBar: PropTypes.bool,
    navMenu: PropTypes.bool,
    hidden: PropTypes.bool,
    originPath: PropTypes.string,
    onBackButtonClick: PropTypes.func,
    pageHead: PropTypes.bool,
    hdrInfo: PropTypes.shape({
        gamma: PropTypes.string,
    }),
};

module.exports = HorizontalNavBar;
