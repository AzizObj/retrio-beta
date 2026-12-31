// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useTranslation } = require('react-i18next');
const useTranslate = require('stremio/common/useTranslate');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { default: Image } = require('stremio/components/Image');
const { getAddonHost, isPersonalLink } = require('stremio/common/addonUrl');
const styles = require('./styles');

const AddonDetails = ({ className, id, name, version, logo, description, types, transportUrl, official, receivesWatchActivity }) => {
    const { t } = useTranslation();
    const { typesTitle } = useTranslate();
    const host = typeof transportUrl === 'string' ? getAddonHost(transportUrl) : null;
    const renderLogoFallback = React.useCallback(() => (
        <Icon className={styles['icon']} name={'addons'} />
    ), []);
    return (
        <div className={classnames(className, styles['addon-details-container'])}>
            <div className={styles['heading']}>
                <div className={styles['logo-place']}>
                    <Image
                        className={styles['logo']}
                        src={logo}
                        alt={' '}
                        renderFallback={renderLogoFallback}
                    />
                </div>
                <div className={styles['words']}>
                    <h2 className={styles['name']} dir={'auto'}>{typeof name === 'string' && name.length > 0 ? name : id}</h2>
                    <div className={styles['facts']}>
                        {typeof version === 'string' && version.length > 0 ? <span>{t('ADDONS_VERSION', { version })}</span> : null}
                        {Array.isArray(types) && types.length > 0 ? <span>{typesTitle(types)}</span> : null}
                    </div>
                </div>
            </div>
            {
                typeof description === 'string' && description.length > 0 ?
                    <p className={styles['description']} dir={'auto'}>{description}</p>
                    :
                    null
            }
            {
                host !== null ?
                    <div className={styles['source']}>
                        <Icon className={styles['source-icon']} name={'link'} />
                        <div className={styles['words']}>
                            <div className={styles['host']} dir={'ltr'}>{host}</div>
                            {isPersonalLink(transportUrl) ? <div className={styles['note']}>{t('ADDON_LINK_HIDDEN')}</div> : null}
                        </div>
                    </div>
                    :
                    null
            }
            {
                receivesWatchActivity ?
                    <div className={styles['source']}>
                        <Icon className={styles['source-icon']} name={'eye'} />
                        <div className={styles['words']}>{t('ADDON_WATCH_ACTIVITY_WARNING')}</div>
                    </div>
                    :
                    null
            }
            {!official ? <p className={styles['disclaimer']}>{t('ADDON_DISCLAIMER')}</p> : null}
        </div>
    );
};

AddonDetails.propTypes = {
    className: PropTypes.string,
    id: PropTypes.string,
    name: PropTypes.string,
    version: PropTypes.string,
    logo: PropTypes.string,
    description: PropTypes.string,
    types: PropTypes.arrayOf(PropTypes.string),
    transportUrl: PropTypes.string,
    official: PropTypes.bool,
    receivesWatchActivity: PropTypes.bool,
};

module.exports = AddonDetails;
