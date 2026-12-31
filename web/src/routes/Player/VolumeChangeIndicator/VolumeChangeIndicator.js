// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const getVolumeLimit = require('stremio/common/getVolumeLimit');
const { default: Icon } = require('@stremio/stremio-icons/react');
const PropTypes = require('prop-types');
const styles = require('./styles');
const { useBinaryState, usePlatform } = require('stremio/common');

const VolumeChangeIndicator = React.memo(({ muted, volume }) => {
    const { shell } = usePlatform();
    const maximum = getVolumeLimit(shell.active);
    const level = muted ? 0 : Math.round(volume);
    const [volumeIndicatorOpen, openVolumeIndicator, closeVolumeIndicator] = useBinaryState(false);
    const volumeChangeTimeout = React.useRef(null);
    const prevVolume = React.useRef(level);

    const iconName = React.useMemo(() => {
        return (typeof muted === 'boolean' && muted) ? 'volume-mute' :
            volume === null || isNaN(volume) ? 'volume-off' :
                volume === 0 ? 'volume-mute' :
                    volume < 30 ? 'volume-low' :
                        volume < 70 ? 'volume-medium' :
                            'volume-high';
    }, [muted, volume]);

    React.useEffect(() => {
        if (prevVolume.current !== level) {
            openVolumeIndicator();
            if (volumeChangeTimeout.current) clearTimeout(volumeChangeTimeout.current);
            volumeChangeTimeout.current = setTimeout(closeVolumeIndicator, 1000);
        }

        prevVolume.current = level;
    }, [level]);

    React.useEffect(() => {
        return () => {
            if (volumeChangeTimeout.current) clearTimeout(volumeChangeTimeout.current);
        };
    }, []);

    if (!volumeIndicatorOpen) return null;
    return (
        <div className={styles['volume']} data-volume={true} dir={'ltr'} role={'status'}>
            {level > 100 ? <img src={require('../art/moment-volume-boost.svg')} alt={''} /> :
                <Icon name={iconName} className={styles['volume-icon']} />}
            <div className={styles['line']}>
                <div style={{ width: level / maximum * 100 + '%' }} />
                {maximum > 100 && <span style={{ insetInlineStart: 10000 / maximum + '%' }}>{100}</span>}
            </div>
            <bdi>{level}%</bdi>
        </div>
    );
});

VolumeChangeIndicator.displayName = 'VolumeChangeIndicator';

module.exports = VolumeChangeIndicator;

VolumeChangeIndicator.propTypes = {
    muted: PropTypes.bool,
    volume: PropTypes.number
};
