import React from 'react';
import { useTranslation } from 'react-i18next';
import { useMediaQuery, usePlatform } from 'stremio/common';
import { NARROW_BAR } from 'stremio/common/CustomInterface';
import { ColorInput } from 'stremio/components';
import PlayerButtonsPicker from 'stremio/components/PlayerButtonsPicker';
import { Cell, Choice, Group, KeySwitch, More } from '../components';
import SubtitlesPositionSlider from './SubtitlesPositionSlider';
import SubtitlesPreview from './SubtitlesPreview';
import useExtraToggle from './useExtraToggle';
import useSourceChoiceOptions from './useSourceChoiceOptions';
import usePlayerOptions from './usePlayerOptions';
import useSubtitlesFontSelect from './useSubtitlesFontSelect';
import useSubtitlesPosition from './useSubtitlesPosition';
import styles from './Player.less';

const SUBTITLE_LOOKS = ['subColor', 'subBg', 'subOutline', 'subBold', 'ass'];

type Props = {
    profile: Profile,
};

const Player = ({ profile }: Props) => {
    const { t } = useTranslation();
    const { shell } = usePlatform();
    const narrowBar = useMediaQuery(NARROW_BAR);

    const {
        canLockLandscape,
        landscapeLockToggle,
        subtitlesLanguageSelect,
        secondarySubtitlesLanguageSelect,
        subtitlesSizeSelect,
        subtitlesTextColorInput,
        subtitlesBackgroundColorInput,
        subtitlesOutlineColorInput,
        subtitlesBoldToggle,
        assSubtitlesStylingToggle,
        audioLanguageSelect,
        secondaryAudioLanguageSelect,
        seekTimeDurationSelect,
        seekShortTimeDurationSelect,
        playInExternalPlayerSelect,
        nextVideoPopupDurationSelect,
        bingeWatchingToggle,
        showClockToggle,
        playerLoadingStatisticsToggle,
    } = usePlayerOptions(profile);
    const subtitlesFontSelect = useSubtitlesFontSelect();
    const subtitlesPosition = useSubtitlesPosition();
    const subtitleSyncToggle = useExtraToggle('subtitleSync');
    const seekPicturesToggle = useExtraToggle('seekPictures');
    const autoSkipToggle = useExtraToggle('autoSkip');
    const { orderSelect, qualitySelect, sizeSelect, hasLimits } = useSourceChoiceOptions();

    return (
        <React.Fragment>
            <Group title={t('SETTINGS_SECTION_SUBTITLES')}>
                <div className={styles['screen']}>
                    <SubtitlesPreview settings={profile.settings} position={subtitlesPosition.value} />
                    <div className={styles['beside']}>
                        <Choice rowId={'subLang'} label={t('SETTINGS_SUBTITLES_LANGUAGE')} {...subtitlesLanguageSelect} />
                        <Choice rowId={'secondarySubLang'} label={t('SETTINGS_SECONDARY_SUBTITLES_LANGUAGE')} {...secondarySubtitlesLanguageSelect} />
                        <Choice rowId={'subFont'} label={t('SETTINGS_SUBTITLES_FONT')} {...subtitlesFontSelect} />
                    </div>
                </div>
                <Choice rowId={'subSize'} label={t('SETTINGS_SUBTITLES_SIZE')} {...subtitlesSizeSelect} />
                <Cell rowId={'subPos'} label={t('PLAYER_SUBTITLES_VERTICAL_POSITION')}>
                    <SubtitlesPositionSlider label={t('PLAYER_SUBTITLES_VERTICAL_POSITION')} {...subtitlesPosition} />
                </Cell>
                {shell.capabilities.subtitleSync &&
                    <KeySwitch rowId={'autoSync'} label={t('PLAYER_EXTRA_SYNC')} description={t('PLAYER_EXTRA_SYNC_DESC')} {...subtitleSyncToggle} />
                }
                <More label={t('SETTINGS_MORE_SUBTITLES')} rowIds={SUBTITLE_LOOKS}>
                    <Cell rowId={'subColor'} label={t('SETTINGS_SUBTITLES_COLOR')}>
                        <ColorInput className={'color-input'} {...subtitlesTextColorInput} />
                    </Cell>
                    <Cell rowId={'subBg'} label={t('SETTINGS_SUBTITLES_COLOR_BACKGROUND')}>
                        <ColorInput className={'color-input'} {...subtitlesBackgroundColorInput} />
                    </Cell>
                    <Cell rowId={'subOutline'} label={t('SETTINGS_SUBTITLES_COLOR_OUTLINE')}>
                        <ColorInput className={'color-input'} {...subtitlesOutlineColorInput} />
                    </Cell>
                    <KeySwitch rowId={'subBold'} label={t('BOLD')} {...subtitlesBoldToggle} />
                    <KeySwitch rowId={'ass'} label={t('SETTINGS_ASS_SUBTITLES_STYLING')} {...assSubtitlesStylingToggle} />
                </More>
            </Group>
            <Group title={t('SETTINGS_SECTION_CONTROLS')}>
                <Choice rowId={'seek'} label={t('SETTINGS_SEEK_KEY')} {...seekTimeDurationSelect} />
                <Choice rowId={'seekShift'} label={t('SETTINGS_SEEK_KEY_SHIFT')} {...seekShortTimeDurationSelect} />
                <KeySwitch rowId={'clock'} label={t('SETTINGS_PLAYER_SHOW_CLOCK')} {...showClockToggle} />
                <KeySwitch rowId={'loadingStats'} label={t('SETTINGS_PLAYER_SHOW_LOADING_STATISTICS')} {...playerLoadingStatisticsToggle} />
                {shell.capabilities.seekPreview &&
                    <KeySwitch rowId={'seekPictures'} label={t('PLAYER_EXTRA_PICTURES')} description={t('PLAYER_EXTRA_PICTURES_DESC')} {...seekPicturesToggle} />
                }
            </Group>
            <Group rowId={'bar'} title={t('UI_PLAYER_BAR')} description={narrowBar ? `${t('UI_PLAYER_BAR_HINT')} ${t('UI_PLAYER_BAR_NARROW')}` : t('UI_PLAYER_BAR_HINT')} padded={true}>
                <PlayerButtonsPicker />
            </Group>
            <Group small={true} title={t('SETTINGS_SECTION_AUDIO')}>
                <Choice rowId={'audio'} label={t('SETTINGS_DEFAULT_AUDIO_TRACK')} {...audioLanguageSelect} />
                <Choice rowId={'secondaryAudio'} label={t('SETTINGS_SECONDARY_AUDIO_TRACK')} {...secondaryAudioLanguageSelect} />
            </Group>
            <Group small={true} title={t('SETTINGS_SECTION_AUTO_PLAY')}>
                <KeySwitch rowId={'auto'} label={t('AUTO_PLAY')} {...bingeWatchingToggle} />
                <Choice rowId={'popup'} label={t('SETTINGS_NEXT_VIDEO_POPUP_DURATION')} {...nextVideoPopupDurationSelect} />
                {shell.capabilities.introFinder &&
                    <KeySwitch rowId={'autoSkip'} label={t('PLAYER_EXTRA_SKIP')} description={t('PLAYER_EXTRA_SKIP_DESC')} {...autoSkipToggle} />
                }
            </Group>
            <Group title={t('SOURCE_CHOICE')} description={t('SOURCE_CHOICE_DESC')}>
                <Choice rowId={'sourceOrder'} label={t('SOURCE_ORDER')} {...orderSelect} />
                {hasLimits &&
                    <React.Fragment>
                        <Choice rowId={'sourceQuality'} label={t('SOURCE_QUALITY_LIMIT')} {...qualitySelect} />
                        <Choice rowId={'sourceSize'} label={t('SOURCE_SIZE_LIMIT')} {...sizeSelect} />
                    </React.Fragment>
                }
            </Group>
            <Group small={true} title={t('SETTINGS_SECTION_ADVANCED')}>
                {canLockLandscape &&
                    <KeySwitch rowId={'landscape'} label={t('SETTINGS_PLAYER_LANDSCAPE_LOCK')} {...landscapeLockToggle} />
                }
                <Choice rowId={'external'} label={t('SETTINGS_PLAY_IN_EXTERNAL_PLAYER')} {...playInExternalPlayerSelect} />
            </Group>
        </React.Fragment>
    );
};

export default Player;
