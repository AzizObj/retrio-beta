// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { useTranslation } = require('react-i18next');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { Button } = require('stremio/components');
const { default: Avatar } = require('stremio/components/Avatar');
const { default: useInstallPrompt } = require('stremio/common/useInstallPrompt');
const { withCoreSuspender } = require('stremio/common/CoreSuspender');
const { useDownloads } = require('stremio/common/Downloads');
const { default: useAccountMenu } = require('stremio/common/useAccountMenu');
const styles = require('./styles.less');

const NavMenuContent = ({ onClick, onClose }) => {
    const { t } = useTranslation();
    const { profile, avatarUrl, profileName, logout, playClipboard } = useAccountMenu(onClose);
    const keepsFilms = useDownloads() !== null;
    const install = useInstallPrompt();

    const signedIn = profile.auth !== null;
    const renderRow = (icon, label, props) => (
        <Button className={styles['row']} title={label} activateOnSpace={true} {...props}>
            <Icon className={styles['icon']} name={icon} />
            <div className={styles['label']}>{label}</div>
        </Button>
    );

    return (
        <div className={styles['nav-menu-container']} onClick={onClick}>
            <div className={styles['person']}>
                <Avatar className={styles['avatar']} src={avatarUrl} />
                <div className={styles['name']} dir={'auto'}>{profileName}</div>
            </div>
            <div className={styles['section']}>
                {renderRow('person-outline', t('USER_PROFILES_SWITCH_PROFILE'), { href: '#/user-profiles' })}
                {signedIn ? null : renderRow('library', t('MOVE_SHORT'), { href: '#/move' })}
                {signedIn ? null : renderRow('person-outline', t('SIGN_IN_OLD'), { href: '#/intro' })}
                {keepsFilms ? renderRow('download', t('DOWNLOADS'), { href: '#/downloads' }) : null}
                {renderRow('link', t('PLAY_URL_MAGNET_LINK'), { onClick: playClipboard })}
                {install !== null ? renderRow('download', t('INSTALL_APP'), { onClick: install }) : null}
                <Button className={classnames(styles['row'], styles['settings-option'])} title={t('SETTINGS')} href={'#/settings'}>
                    <Icon className={styles['icon']} name={'settings'} />
                    <div className={styles['label']}>{t('SETTINGS')}</div>
                </Button>
            </div>
            {
                signedIn ?
                    <div className={styles['section']}>
                        {renderRow('exit', t('LOG_OUT'), { onClick: logout })}
                    </div>
                    :
                    null
            }
        </div>
    );
};

NavMenuContent.propTypes = {
    onClick: PropTypes.func,
    onClose: PropTypes.func.isRequired,
};

const NavMenuContentFallback = () => (
    <div className={styles['nav-menu-container']} />
);

module.exports = withCoreSuspender(NavMenuContent, NavMenuContentFallback);
