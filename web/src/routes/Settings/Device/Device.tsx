// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useDiscord, usePlatform } from 'stremio/common';
import { Choice, Group, KeySwitch, More } from '../components';
import useDeviceOptions from './useDeviceOptions';

const FOR_EXPERTS = ['passthrough', 'hwdec', 'gpu', 'videoMode', 'mpvConfig'];

type Props = {
    profile: Profile,
};

const Device = ({ profile }: Props) => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const { shell } = platform;
    const discord = useDiscord();

    const {
        surroundSoundToggle,
        audioPassthroughToggle,
        hardwareDecodingToggle,
        gpuVideoProcessingToggle,
        videoModeSelect,
        pauseOnMinimizeToggle,
        quitOnCloseToggle,
        escExitFullscreenToggle,
        discordRpcToggle,
        mpvConfigSelect,
    } = useDeviceOptions(profile);

    return (
        <React.Fragment>
            <Group title={t('PLAYBACK')}>
                <KeySwitch rowId={'surround'} label={t('SETTINGS_SURROUND_SOUND')} {...surroundSoundToggle} />
                {
                    shell.active &&
                        <KeySwitch rowId={'pause'} label={t('SETTINGS_PAUSE_MINIMIZED')} {...pauseOnMinimizeToggle} />
                }
                {
                    shell.active &&
                        <More label={t('SETTINGS_MORE_PLAYBACK')} rowIds={FOR_EXPERTS}>
                            {
                                shell.capabilities.audioPassthrough &&
                                    <KeySwitch rowId={'passthrough'} label={t('SETTINGS_AUDIO_PASSTHROUGH')} {...audioPassthroughToggle} />
                            }
                            <KeySwitch rowId={'hwdec'} label={t('SETTINGS_HWDEC')} {...hardwareDecodingToggle} />
                            {
                                shell.capabilities.gpuVideoProcessing &&
                                    <KeySwitch rowId={'gpu'} label={t('SETTINGS_GPU_VIDEO_PROCESSING')} {...gpuVideoProcessingToggle} />
                            }
                            {
                                platform.name === 'windows' &&
                                    <Choice rowId={'videoMode'} label={t('SETTINGS_VIDEO_MODE')} {...videoModeSelect} />
                            }
                            {
                                mpvConfigSelect !== null &&
                                    <Choice rowId={'mpvConfig'} label={t('SETTINGS_MPV_CONFIG')} {...mpvConfigSelect} />
                            }
                        </More>
                }
            </Group>
            {
                shell.active &&
                    <Group title={t('SETTINGS_GROUP_DESKTOP_APP')}>
                        <KeySwitch rowId={'quit'} label={t('SETTINGS_QUIT_ON_CLOSE')} {...quitOnCloseToggle} />
                        <KeySwitch rowId={'esc'} label={t('SETTINGS_FULLSCREEN_EXIT')} {...escExitFullscreenToggle} />
                        {
                            discord.available &&
                                <KeySwitch rowId={'discord'} label={t('SETTINGS_DISCORD')} {...discordRpcToggle} />
                        }
                    </Group>
            }
        </React.Fragment>
    );
};

export default Device;
