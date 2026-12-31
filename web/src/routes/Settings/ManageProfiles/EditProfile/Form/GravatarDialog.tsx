// Copyright (C) 2026 The Noir Authors

import React, { useRef, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { getGravatarUrl, hashGravatarEmail } from 'stremio/common/gravatar';
import { TextInput } from 'stremio/components';
import ModalDialog from 'stremio/components/ModalDialog';
import styles from './Dialogs.less';

type Props = {
    email?: string,
    onChoose: (hash: string) => void,
    onClose: () => void,
};

const isThere = (url: string) => new Promise<boolean>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
});

const GravatarDialog = ({ email, onChoose, onClose }: Props) => {
    const { t } = useTranslation();
    const input = useRef<HTMLInputElement>(null);
    const [error, setError] = useState<string | null>(null);

    const onSelect = async () => {
        if (!input.current?.checkValidity()) return setError(t('INVALID_EMAIL'));

        try {
            const hash = await hashGravatarEmail(input.current.value);
            const url = getGravatarUrl(hash);
            if (url === null || !await isThere(url)) return setError(t('USER_PROFILES_GRAVATAR_NOT_FOUND'));
            // The person may have closed it meanwhile.
            if (input.current === null) return;

            onChoose(hash);
            onClose();
        } catch (error) {
            console.error('GravatarDialog', error);
            setError(t('GENERIC_ERROR_MESSAGE'));
        }
    };

    return (
        <ModalDialog
            title={'Gravatar'}
            buttons={[
                { secondary: true, label: t('BUTTON_CANCEL'), props: { onClick: onClose } },
                { label: t('PLACE_USE'), props: { onClick: onSelect } },
            ]}
            onCloseRequest={onClose}
        >
            <div className={styles['content']}>
                <div className={styles['part']}>
                    <p className={styles['label']}>{t('PROFILE_GRAVATAR_EMAIL')}</p>
                    <TextInput
                        ref={input}
                        className={classNames(styles['email'], { [styles['wrong']]: error !== null })}
                        type={'email'}
                        dir={'ltr'}
                        required={true}
                        aria-label={t('PROFILE_GRAVATAR_EMAIL')}
                        aria-invalid={error !== null}
                        placeholder={'name@example.com'}
                        defaultValue={email}
                        autoFocus={true}
                        data-autofocus={true}
                        onChange={() => setError(null)}
                        onSubmit={onSelect}
                    />
                    <p className={styles['error']} role={'alert'}>{error}</p>
                </div>
            </div>
        </ModalDialog>
    );
};

export default GravatarDialog;
