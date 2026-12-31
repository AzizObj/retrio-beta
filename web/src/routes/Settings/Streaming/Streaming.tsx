import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { useToast } from 'stremio/common';
import { Choice, Group, Row, RowButton } from '../components';
import URLsManager from './URLsManager';
import useStreamingOptions from './useStreamingOptions';
import styles from './Streaming.less';

type Props = {
    profile: Profile,
    streamingServer: StreamingServer,
};

const Streaming = ({ profile, streamingServer }: Props) => {
    const { t } = useTranslation();
    const toast = useToast();

    const {
        streamingServerRemoteUrlInput,
        remoteEndpointSelect,
        cacheSizeSelect,
        cacheLocationSelect,
        cacheLocationError,
        settingsDisabled,
        torrentProfileSelect,
    } = useStreamingOptions(streamingServer);

    const onCopyRemoteUrl = useCallback(() => {
        if (streamingServer.remoteUrl) {
            navigator.clipboard.writeText(streamingServer.remoteUrl)
                .then(() => toast.show({
                    type: 'success',
                    title: t('SETTINGS_REMOTE_URL_COPIED'),
                    timeout: 2500,
                }))
                .catch((error) => console.error('Streaming', error));
        }
    }, [streamingServer.remoteUrl, t]);

    return (
        <React.Fragment>
            <Group rowId={'urls'} title={t('SETTINGS_GROUP_STREAMING_SERVER')} padded={true}>
                <URLsManager selectedUrl={profile.settings.streamingServerUrl} settings={streamingServer.settings} />
            </Group>
            {
                streamingServerRemoteUrlInput.value !== null &&
                    <Group>
                        <Row rowId={'remoteUrl'} label={t('SETTINGS_REMOTE_URL')} description={streamingServerRemoteUrlInput.value} stackOnPhone={true}>
                            <RowButton label={t('COPY')} onClick={onCopyRemoteUrl} />
                        </Row>
                    </Group>
            }
            {
                streamingServer.settings?.type === 'Ready' &&
                    <Group
                        title={t('SETTINGS_GROUP_SERVER_OPTIONS')}
                        description={streamingServerRemoteUrlInput.value !== null ? t('SETTINGS_SERVER_OPTIONS_REMOTE_DESC') : undefined}
                    >
                        {
                            // Only to turn it off: nothing in the app uses it.
                            remoteEndpointSelect?.value &&
                                <Choice rowId={'https'} label={t('SETTINGS_STREAMING_HTTPS_ENDPOINT')} {...remoteEndpointSelect} disabled={settingsDisabled} />
                        }
                        {
                            cacheSizeSelect !== null &&
                                <Choice rowId={'cache'} label={t('SETTINGS_SERVER_CACHE_SIZE')} {...cacheSizeSelect} disabled={settingsDisabled} />
                        }
                        {
                            cacheLocationSelect !== null &&
                                <Choice rowId={'drive'} label={t('SETTINGS_CACHING_DRIVE')} description={cacheLocationError || undefined} {...cacheLocationSelect} />
                        }
                        {
                            torrentProfileSelect !== null &&
                                <Choice rowId={'torrent'} label={t('SETTINGS_SERVER_TORRENT_PROFILE')} {...torrentProfileSelect} disabled={settingsDisabled} />
                        }
                    </Group>
            }
            {
                streamingServer.settings?.type === 'Err' &&
                    <Group>
                        <div className={styles['notice']} role={'status'}>
                            <Icon className={styles['icon']} name={'warning'} />
                            <div className={styles['text']}>
                                <div className={styles['title']}>{t('SETTINGS_SERVER_OFFLINE_TITLE')}</div>
                                <p className={styles['description']}>{t('SETTINGS_SERVER_OFFLINE_DESC')}</p>
                            </div>
                        </div>
                    </Group>
            }
        </React.Fragment>
    );
};

export default Streaming;
