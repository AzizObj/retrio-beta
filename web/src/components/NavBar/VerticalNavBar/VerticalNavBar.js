// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { useTranslation } = require('react-i18next');
const { default: Button } = require('stremio/components/Button');
const { default: Avatar } = require('stremio/components/Avatar');
const NavMenu = require('../HorizontalNavBar/NavMenu');
const NavTabButton = require('./NavTabButton');
const styles = require('./styles');
const tabStyles = require('./NavTabButton/styles');

const VerticalNavBar = React.memo(React.forwardRef(({ className, selected, tabs, account }, ref) => {
    const { t } = useTranslation();
    const accountSelected = selected === 'downloads';
    const renderAccount = React.useCallback(({ ref, className, onClick, avatar, menuOpen }) => (
        <Button
            ref={ref}
            className={classnames(className, styles['nav-tab-button'], styles['account'], tabStyles['nav-tab-button-container'], { 'selected': accountSelected })}
            aria-label={t('ACCOUNT')}
            aria-haspopup={'true'}
            aria-expanded={menuOpen}
            aria-current={accountSelected ? 'page' : undefined}
            onClick={onClick}
            activateOnSpace={true}
        >
            <Avatar src={avatar} className={styles['avatar']} small />
            <span className={tabStyles['label']} aria-hidden={true}>{t('ACCOUNT')}</span>
        </Button>
    ), [accountSelected, t]);
    return (
        <nav ref={ref} className={classnames(className, styles['vertical-nav-bar-container'])} data-rail={''}>
            {
                Array.isArray(tabs) ?
                    tabs.map((tab) => (
                        <NavTabButton
                            key={tab.id}
                            className={classnames(styles['nav-tab-button'], { [styles['settings']]: tab.id === 'settings' })}
                            selected={tab.id === selected}
                            href={tab.href}
                            logo={tab.logo}
                            icon={tab.icon}
                            label={t(tab.label)}
                            onClick={tab.onClick}
                        />
                    ))
                    :
                    null
            }
            {account && <NavMenu renderLabel={renderAccount} portal={true} beside={true} autoFocus={true} />}
        </nav>
    );
}));

VerticalNavBar.displayName = 'VerticalNavBar';

VerticalNavBar.propTypes = {
    className: PropTypes.string,
    selected: PropTypes.string,
    account: PropTypes.bool,
    tabs: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string,
        label: PropTypes.string,
        logo: PropTypes.string,
        icon: PropTypes.string,
        href: PropTypes.string,
        onClick: PropTypes.func
    }))
};

module.exports = VerticalNavBar;
