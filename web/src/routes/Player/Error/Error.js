// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useTranslation } = require('react-i18next');
const PropTypes = require('prop-types');
const classNames = require('classnames');
const { default: Icon } = require('@stremio/stremio-icons/react');
const { Button } = require('stremio/components');
const styles = require('./styles');

const Error = React.forwardRef(({ className, code, message, stream, onRetry, onBack, onOtherSource }, ref) => {
    const { t } = useTranslation();

    const [playlist, fileName] = React.useMemo(() => {
        return [
            stream?.deepLinks?.externalPlayer?.playlist,
            stream?.deepLinks?.externalPlayer?.fileName,
        ];
    }, [stream]);

    return (
        <div ref={ref} className={classNames(className, styles['error'])}>
            <img className={styles['error-image']} src={require('../art/moment-paused.svg')} alt={''} />
            <div className={styles['error-label']} title={message}>{message}</div>
            {
                code === 2 ?
                    <div className={styles['error-sub']} title={t('EXTERNAL_PLAYER_HINT')}>{t('EXTERNAL_PLAYER_HINT')}</div>
                    :
                    null
            }
            <div className={styles['buttons']}>
                <Button className={classNames(styles['button'], styles['main'])} onClick={onRetry}>{t('TRY_AGAIN')}</Button>
                {
                    onOtherSource !== null ?
                        <Button className={styles['button']} title={t('FILM_OTHER_SOURCE')} onClick={onOtherSource}>
                            <div className={styles['label']}>{t('FILM_OTHER_SOURCE')}</div>
                        </Button>
                        :
                        null
                }
                <Button className={styles['button']} onClick={onBack}>{t('BACK')}</Button>
                {
                    playlist && fileName ?
                        <Button
                            className={styles['button']}
                            title={t('PLAYER_OPEN_IN_EXTERNAL')}
                            href={playlist}
                            download={fileName}
                            target={'_blank'}
                        >
                            <Icon className={styles['icon']} name={'ic_downloads'} />
                            <div className={styles['label']}>{t('PLAYER_OPEN_IN_EXTERNAL')}</div>
                        </Button>
                        :
                        null
                }
            </div>
        </div>
    );
});

Error.propTypes = {
    className: PropTypes.string,
    code: PropTypes.number,
    message: PropTypes.string,
    stream: PropTypes.object,
    onBack: PropTypes.func,
    onRetry: PropTypes.func,
    onOtherSource: PropTypes.func,
};

module.exports = Error;
