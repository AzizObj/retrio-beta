// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import ModalDialog from 'stremio/components/ModalDialog';
import styles from './AskToRemove.less';

type Props = {
    title: string,
    // What goes away with it.
    text: string,
    onRemove: () => void,
    onClose: () => void,
};

// Enter alone removes nothing: the way back is the first key.
const AskToRemove = ({ title, text, onRemove, onClose }: Props) => {
    const { t } = useTranslation();
    const onClick = () => {
        onRemove();
        onClose();
    };

    return (
        <ModalDialog
            title={title}
            autoFocus={true}
            buttons={[
                { secondary: true, label: t('BUTTON_CANCEL'), props: { onClick: onClose, 'data-autofocus': true } },
                { label: t('REMOVE_IT'), props: { onClick } },
            ]}
            onCloseRequest={onClose}
        >
            <p className={styles['text']}>{text}</p>
        </ModalDialog>
    );
};

export default AskToRemove;
