// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { default: useRouteFocused } = require('stremio/common/useRouteFocused');
const Popup = require('stremio/components/Popup');
const useBinaryState = require('stremio/common/useBinaryState');
const useProfile = require('stremio/common/useProfile');
const { getAvatarOwner } = require('stremio/common/CustomAvatar');
const { useAvatar } = require('stremio/common/useAvatar');
const { useProfiles } = require('stremio/common/useProfiles');
const NavMenuContent = require('./NavMenuContent');

const NavMenu = ({ renderLabel: renderLabelProp, renderMenu: renderMenuProp, className, portal, beside, menuClassName, hidden, autoFocus }) => {
    const routeFocused = useRouteFocused();
    const profile = useProfile();
    const { currentProfile } = useProfiles();
    const [menuOpen, , closeMenu, toggleMenu] = useBinaryState(false);
    const popupLabelOnClick = React.useCallback((event) => {
        if (!event.nativeEvent.togglePopupPrevented) {
            toggleMenu();
        }
    }, [toggleMenu]);
    const popupMenuOnClick = React.useCallback((event) => {
        event.nativeEvent.togglePopupPrevented = true;
    }, []);
    const { avatarUrl } = useAvatar({
        owner: getAvatarOwner(profile, currentProfile),
        profileAvatar: currentProfile?.avatar,
        profileGravatar: currentProfile?.gravatar,
        userAvatar: profile.auth?.user?.avatar,
    });
    const renderLabel = React.useCallback(({ ref, className, children }) => (
        renderLabelProp({
            ref,
            className: classnames(className, { 'active': menuOpen }),
            onClick: hidden ? undefined : popupLabelOnClick,
            children,
            profile,
            avatar: avatarUrl,
            menuOpen,
            hidden
        })
    ), [menuOpen, popupLabelOnClick, renderLabelProp, avatarUrl, hidden, profile]);
    const renderMenu = React.useCallback(() => {
        return renderMenuProp ?
            renderMenuProp({ onClose: closeMenu, onClick: popupMenuOnClick }) :
            <NavMenuContent onClick={popupMenuOnClick} onClose={closeMenu} />;
    }, [renderMenuProp, popupMenuOnClick, closeMenu]);
    React.useEffect(() => {
        if (!routeFocused || hidden) {
            closeMenu();
        }
    }, [routeFocused, hidden, closeMenu]);
    return (
        <Popup
            open={menuOpen && routeFocused && !hidden}
            direction={'bottom-left'}
            portal={portal}
            beside={beside}
            autoFocus={autoFocus}
            menuClassName={menuClassName}
            onCloseRequest={closeMenu}
            renderLabel={renderLabel}
            renderMenu={renderMenu}
            className={className}
        />
    );
};

NavMenu.propTypes = {
    renderLabel: PropTypes.func,
    renderMenu: PropTypes.func,
    className: PropTypes.string,
    portal: PropTypes.bool,
    beside: PropTypes.bool,
    autoFocus: PropTypes.bool,
    menuClassName: PropTypes.string,
    hidden: PropTypes.bool,
};

module.exports = NavMenu;
