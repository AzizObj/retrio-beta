// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, PinCode } from 'stremio/components';
import ModalDialog from 'stremio/components/ModalDialog';
import styles from './Dialogs.less';

type Props = {
    hasPin: boolean,
    // An empty one takes it away.
    onPin: (pin: string) => void | Promise<unknown>,
    onClose: () => void,
};

const LENGTH = 4;

const PinDialog = ({ hasPin, onPin, onClose }: Props) => {
    const { t } = useTranslation();
    const [pin, setPin] = useState('');
    const [again, setAgain] = useState('');
    const [error, setError] = useState<string | null>(null);
    const againRef = useRef<HTMLInputElement>(null);
    const isSaving = useRef(false);
    const isOpen = useRef(true);
    useEffect(() => {
        isOpen.current = true;
        return () => { isOpen.current = false; };
    }, []);

    const onFirst = (pin: string) => {
        setPin(pin);
        setError(null);
        if (pin.length === LENGTH) againRef.current?.focus();
    };

    const onSecond = (again: string) => {
        setAgain(again);
        setError(null);
    };

    const finish = async (pin: string) => {
        if (isSaving.current) return;
        isSaving.current = true;
        try {
            await onPin(pin);
        } catch (error) {
            // Whoever believes that the PIN is kept leaves the profile open for everybody.
            console.error('PinDialog', error);
            setError(t('PLAIN_NO_ROOM'));
            isSaving.current = false;
            return;
        }
        // It may have been closed meanwhile, and another one opened.
        if (isOpen.current) onClose();
    };

    const onSave = () => {
        if (pin.length === LENGTH && pin === again) return finish(pin);

        setAgain('');
        setError(t(pin.length === LENGTH && again.length === LENGTH ? 'USER_PROFILES_PIN_MATCH_ERROR' : 'PROFILE_PIN_SHORT'));
    };

    return (
        <ModalDialog
            title={t(hasPin ? 'USER_PROFILES_CHANGE_PIN' : 'USER_PROFILES_SET_PIN')}
            buttons={[
                { secondary: true, label: t('BUTTON_CANCEL'), props: { onClick: onClose } },
                { label: t('BUTTON_SAVE'), props: { onClick: onSave } },
            ]}
            onCloseRequest={onClose}
        >
            <div className={styles['content']}>
                <div className={styles['part']}>
                    <p className={styles['label']}>{t('PROFILE_PIN_NEW')}</p>
                    <PinCode label={t('PROFILE_PIN_NEW')} value={pin} small={true} autoFocus={true} error={null} onChange={onFirst} />
                </div>
                <div className={styles['part']}>
                    <p className={styles['label']}>{t('USER_PROFILES_CONFIRM_PIN')}</p>
                    <PinCode ref={againRef} label={t('USER_PROFILES_CONFIRM_PIN')} value={again} small={true} error={error} onChange={onSecond} onSubmit={onSave} />
                </div>
                {hasPin ? <Button className={styles['remove']} activateOnSpace={true} onClick={() => finish('')}>{t('USER_PROFILES_REMOVE_PIN')}</Button> : null}
            </div>
        </ModalDialog>
    );
};

export default PinDialog;
