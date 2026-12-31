// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { TextInput } from 'stremio/components';
import ProfilePicture from 'stremio/components/ProfilePicture';
import TapeLine from 'stremio/components/TapeLine';
import WrittenLine from 'stremio/components/WrittenLine';
import styles from './Scene.less';

type Props = {
    name: string,
    oldName: string,
    cassette: number,
    picture: string | null,
    readOnly: boolean,
    autoFocus: boolean,
    onName: (name: string) => void,
    onSubmit?: () => void,
};

const TAPE = 'M-4000 700H-20C60 700 110 716 190 716H640C740 716 838 716 838 652C838 596 742 596 742 652C742 716 800 740 830 800C870 890 838 1000 838 1100V5000';

// The cassette lies on its tape, and the name under it is written right there.
const Scene = ({ name, oldName, cassette, picture, readOnly, autoFocus, onName, onSubmit }: Props) => {
    const { t } = useTranslation();

    return (
        <div className={styles['start']}>
            <div className={styles['scene']}>
                <TapeLine className={styles['tape']} viewBox={'0 40 890 1040'} paths={[TAPE]} />
                <ProfilePicture className={styles['picture']} cassette={cassette} picture={picture} />
                <WrittenLine className={styles['name']} text={name}>
                    <TextInput
                        dir={'auto'}
                        aria-label={t('USER_PROFILES_PROFILE_NAME')}
                        placeholder={oldName || t('USER_PROFILES_PROFILE_NAME')}
                        value={name}
                        readOnly={readOnly}
                        autoFocus={autoFocus}
                        onChange={(event) => onName(event.target.value)}
                        onBlur={() => name.trim() === '' && oldName !== '' && onName(oldName)}
                        onSubmit={onSubmit}
                    />
                </WrittenLine>
            </div>
        </div>
    );
};

export default Scene;
