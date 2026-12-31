// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { removeCustomAvatar, saveCustomAvatar, useCustomAvatar } from 'stremio/common/CustomAvatar';
import pickFiles from 'stremio/common/pickFiles';
import PlacePicture from 'stremio/components/PlacePicture';
import { Row, RowButton } from '../components';
import styles from './Account.less';

type Props = {
    owner: string,
    name: string,
    cassette: number,
};

const AvatarRow = ({ owner, name, cassette }: Props) => {
    const { t } = useTranslation();
    const customAvatar = useCustomAvatar(owner);
    const [file, setFile] = useState<File | null>(null);

    const onChoose = useCallback(async () => {
        const [file] = await pickFiles('image/*');
        if (file !== undefined) setFile(file);
    }, []);

    const onUse = useCallback((picture: string) => saveCustomAvatar(owner, picture), [owner]);
    const onClose = useCallback(() => setFile(null), []);
    const onRemove = useCallback(() => removeCustomAvatar(owner), [owner]);

    return (
        <Row rowId={'avatar'} label={t('CUSTOM_AVATAR')} description={t('CUSTOM_AVATAR_DESC')} stackOnPhone={true}>
            <div className={styles['avatar-actions']}>
                {
                    customAvatar !== null &&
                        <RowButton label={t('CUSTOM_AVATAR_REMOVE')} onClick={onRemove} />
                }
                <RowButton label={t(customAvatar !== null ? 'PROFILE_PICTURE_OTHER' : 'PROFILE_PICTURE_CHOOSE')} onClick={onChoose} />
            </div>
            {file !== null ? <PlacePicture file={file} name={name} cassette={cassette} onUse={onUse} onClose={onClose} /> : null}
        </Row>
    );
};

export default AvatarRow;
