// Copyright (C) 2026 The Noir Authors

const React = require('react');
const PropTypes = require('prop-types');
const { useRouteActive } = require('stremio/common/useRouteFocused');
const { useProfiles } = require('stremio/common/useProfiles');
const { useVerticalNavGamepadNavigation } = require('stremio/services/GamepadNavigation');
const VerticalNavBar = require('./VerticalNavBar');

const TABS = [
    { id: 'search', label: 'SEARCH', icon: 'search', href: '/search' },
    { id: 'board', label: 'NAV_HOME', icon: 'home', href: '/' },
    { id: 'discover', label: 'Discover', icon: 'discover', href: '/discover' },
    { id: 'library', label: 'Library', icon: 'library', href: '/library' },
    { id: 'calendar', label: 'Calendar', icon: 'calendar', href: '/calendar' },
    { id: 'addons', label: 'ADDONS', icon: 'addons', href: '/addons' },
    { id: 'settings', label: 'SETTINGS', icon: 'settings', href: '/settings' },
];

const TABS_WITHOUT_ADDONS = TABS.filter(({ id }) => id !== 'addons');

const getRailRoute = (path) => {
    const segment = path.split(/[/?#]/)[1];
    if (segment === 'continuewatching') return 'library';
    if (segment === 'downloads') return 'downloads';
    return TABS.find(({ href }) => href === `/${segment}`)?.id;
};

let sidebarFocused = false;

const FrameRail = ({ className, route }) => {
    const { currentProfile } = useProfiles();
    const active = useRouteActive();
    const ref = React.useRef(null);
    const selected = route === 'continue_watching' ? 'library' : route;
    const tabs = currentProfile?.canManageAddons === false ? TABS_WITHOUT_ADDONS : TABS;
    useVerticalNavGamepadNavigation(tabs, selected);

    React.useLayoutEffect(() => {
        const nav = ref.current;
        if (!active || !nav) return;
        if (sidebarFocused) nav.querySelector('.selected')?.focus({ preventScroll: true });
        return () => {
            sidebarFocused = nav.querySelector(':focus-visible') !== null;
        };
    }, [active]);

    return <VerticalNavBar ref={ref} className={className} selected={selected} tabs={tabs} account={true} />;
};

FrameRail.propTypes = {
    className: PropTypes.string,
    route: PropTypes.string,
};

module.exports = FrameRail;
module.exports.getRailRoute = getRailRoute;
