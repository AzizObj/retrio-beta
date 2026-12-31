import React from 'react';
import { useTranslation } from 'react-i18next';
import { setNamesOwn, useOffersNames, useOwnNames } from 'stremio/common/Films';
import { Choice, Group, KeySwitch } from '../components';
import useInterfaceOptions from './useInterfaceOptions';
import SpotlightSettings, { type SpotlightState } from './SpotlightSettings';
import LayoutPicker from './LayoutPicker';
import ThemePicker from './ThemePicker';

type Props = {
    profile: Profile,
    spotlight: SpotlightState,
};

const Interface = ({ profile, spotlight }: Props) => {
    const { t } = useTranslation();
    const offersNames = useOffersNames();
    const ownNames = useOwnNames();

    const {
        interfaceLanguageSelect,
        interfaceSize,
        hideSpoilersToggle,
        gamepadSupportToggle,
    } = useInterfaceOptions(profile);

    return (
        <React.Fragment>
            <Group title={t('SETTINGS_GROUP_LANGUAGE_DISPLAY')}>
                {/* With one key more, they fill a line of their own. */}
                <Choice rowId={'lang'} label={t('SETTINGS_UI_LANGUAGE')} wide={offersNames} {...interfaceLanguageSelect} />
                {
                    offersNames ?
                        <KeySwitch rowId={'names'} label={t('FILMS_OWN_NAMES')} checked={ownNames} onClick={() => setNamesOwn(!ownNames)} />
                        :
                        null
                }
                <KeySwitch rowId={'blur'} label={t('SETTINGS_BLUR_UNWATCHED_IMAGE')} {...hideSpoilersToggle} />
                <KeySwitch rowId={'gamepad'} label={t('SETTINGS_GAMEPAD')} {...gamepadSupportToggle} />
                <Choice rowId={'zoom'} label={t('SETTINGS_UI_ZOOM')} wide={true} {...interfaceSize} />
            </Group>
            <ThemePicker />
            <LayoutPicker />
            <Group title={t('SETTINGS_SECTION_BOARD')}>
                <SpotlightSettings profile={profile} spotlight={spotlight} />
            </Group>
        </React.Fragment>
    );
};

export default Interface;
