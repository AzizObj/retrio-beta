// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { useBackup } from 'stremio/common/Backup';
import { Row, RowButton } from '../components';

const BackupRow = () => {
    const { t } = useTranslation();
    const { busy, save, restore } = useBackup();

    return (
        <Row rowId={'backup'} label={t('BACKUP')} description={t('BACKUP_DESC')} stackOnPhone={true}>
            <RowButton label={t('BACKUP_RESTORE')} disabled={busy} onClick={restore} />
            <RowButton label={t('BACKUP_SAVE')} disabled={busy} onClick={save} />
        </Row>
    );
};

export default BackupRow;
