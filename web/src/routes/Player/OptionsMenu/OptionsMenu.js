// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { useTranslation } = require('react-i18next');
const { usePlatform, useToast, useStreamingServer } = require('stremio/common');
const { getDownloadId, useDownloadFilm } = require('stremio/common/Downloads');
const { default: ensureVideoDownloadUrl } = require('stremio/common/ensureVideoDownloadUrl');
const { default: getOpenAddress } = require('stremio/common/getOpenAddress');
const { default: usePlayOnDevice } = require('../usePlayOnDevice');
const Option = require('./Option');
const styles = require('./styles');

const OptionsMenu = React.memo(React.forwardRef(({ className, tools, episode, film, addon, onClose, stream, playbackDevices, extraSubtitlesTracks, selectedExtraSubtitlesTrackId, onCustomizeRequested }, ref) => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const toast = useToast();
    const streamingServer = useStreamingServer();
    const { streamingUrl, playOnDevice } = usePlayOnDevice(stream);
    const panelRef = React.useRef(null);
    const ownerWindow = () => panelRef.current?.ownerDocument.defaultView ?? window;
    const [downloadUrl, magnetUrl] = React.useMemo(() => {
        return stream?.deepLinks?.externalPlayer ?
            [
                ensureVideoDownloadUrl(stream.deepLinks.externalPlayer.download, [
                    streamingServer.baseUrl,
                    streamingServer.remoteUrl,
                    streamingServer.selected?.transportUrl,
                ]),
                stream.deepLinks.externalPlayer.magnet,
            ]
            :
            [null, null];
    }, [stream, streamingServer.baseUrl, streamingServer.remoteUrl, streamingServer.selected?.transportUrl]);
    const externalDevices = React.useMemo(() => {
        return playbackDevices.filter(({ type }) => type === 'external');
    }, [playbackDevices]);

    const subtitlesTrackUrl = React.useMemo(() => {
        const track = extraSubtitlesTracks?.find(({ id }) => id === selectedExtraSubtitlesTrackId);
        return track?.fallbackUrl ?? track?.url ?? null;
    }, [extraSubtitlesTracks, selectedExtraSubtitlesTrackId]);

    const onCopyStreamButtonClick = React.useCallback(() => {
        if (streamingUrl || downloadUrl) {
            getOpenAddress(platform.shell, streamingUrl || downloadUrl)
                .then((address) => ownerWindow().navigator.clipboard.writeText(address))
                .then(() => {
                    toast.show({
                        type: 'success',
                        title: t('COPIED'),
                        message: t('PLAYER_COPY_STREAM_SUCCESS'),
                        timeout: 3000
                    });
                })
                .catch((e) => {
                    console.error(e);
                    toast.show({
                        type: 'error',
                        title: t('ERROR'),
                        // Not the link itself: it can hold a key of the person.
                        message: t('PLAYER_COPY_STREAM_ERROR'),
                        timeout: 3000
                    });
                });
        }
    }, [platform.shell, streamingUrl, downloadUrl, t]);

    const downloadFilm = useDownloadFilm({ stream: stream ?? null, film, addon });
    const onDownloadVideoButtonClick = React.useCallback(() => {
        // What cannot be kept here goes to the browser.
        if (downloadFilm !== null) downloadFilm();
        else if (downloadUrl) platform.openExternal(downloadUrl);
    }, [downloadUrl, downloadFilm]);

    const onCopyMagnetButtonClick = React.useCallback(() => {
        if (magnetUrl) {
            ownerWindow().navigator.clipboard.writeText(magnetUrl)
                .then(() => {
                    toast.show({
                        type: 'success',
                        title: t('COPIED'),
                        message: t('PLAYER_COPY_MAGNET_LINK_SUCCESS'),
                        timeout: 3000
                    });
                })
                .catch((e) => {
                    console.error(e);
                    toast.show({
                        type: 'error',
                        title: t('ERROR'),
                        message: `${t('PLAYER_COPY_MAGNET_LINK_ERROR')}: ${magnetUrl}`,
                        timeout: 3000
                    });
                });
        }
    }, [magnetUrl, t]);

    const onDownloadSubtitlesClick = React.useCallback(() => {
        subtitlesTrackUrl && platform.openExternal(subtitlesTrackUrl);
    }, [subtitlesTrackUrl]);

    return (
        <div ref={ref} className={classnames(className, styles['options-menu-container'])}>
            <h2 ref={panelRef}>{t('MORE')}</h2>
            {tools.map((tool) => (
                <Option key={tool.id} icon={tool.icon} label={tool.label} value={tool.value} onClick={() => {
                    if (!tool.repeats) onClose();
                    tool.onClick();
                }} />
            ))}
            {
                streamingUrl || downloadUrl ?
                    <Option
                        icon={'link'}
                        label={t('FILM_COPY')}
                        disabled={stream === null}
                        onClick={onCopyStreamButtonClick}
                    />
                    :
                    null
            }
            {
                magnetUrl ?
                    <Option
                        icon={'magnet-link'}
                        label={t('CTX_COPY_MAGNET_LINK')}
                        disabled={stream === null}
                        onClick={onCopyMagnetButtonClick}
                    />
                    :
                    null
            }
            {
                downloadUrl && getDownloadId(stream) === null ?
                    <Option
                        icon={'download'}
                        label={t(episode ? 'FILM_DOWNLOAD_EPISODE' : 'CTX_DOWNLOAD_VIDEO')}
                        disabled={stream === null}
                        onClick={onDownloadVideoButtonClick}
                    />
                    :
                    null
            }
            {
                subtitlesTrackUrl ?
                    <Option
                        icon={'subtitles'}
                        label={t('FILM_DOWNLOAD_SUBS')}
                        disabled={stream === null}
                        onClick={onDownloadSubtitlesClick}
                    />
                    :
                    null
            }
            {
                streamingUrl && externalDevices.map(({ id, name }) => (
                    <Option
                        key={id}
                        icon={'vlc'}
                        label={t('PLAYER_PLAY_IN', { device: name })}
                        deviceId={id}
                        disabled={stream === null}
                        onClick={playOnDevice}
                    />
                ))
            }
            {onCustomizeRequested && <Option icon={'swap'} label={t('FILM_ARRANGE')} onClick={onCustomizeRequested} />}
        </div>
    );
}));

OptionsMenu.propTypes = {
    className: PropTypes.string,
    tools: PropTypes.array,
    episode: PropTypes.bool,
    film: PropTypes.object,
    addon: PropTypes.string,
    onClose: PropTypes.func,
    stream: PropTypes.object,
    playbackDevices: PropTypes.array,
    extraSubtitlesTracks: PropTypes.array,
    selectedExtraSubtitlesTrackId: PropTypes.string,
    onCustomizeRequested: PropTypes.func,
};

module.exports = OptionsMenu;
