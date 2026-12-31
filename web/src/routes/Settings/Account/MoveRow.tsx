// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Row, RowButton } from '../components';

type Props = {
    isGuest: boolean,
};

// The same way for both: a guest brings the library of an account, and whoever is signed in keeps it here without one.
const MoveRow = ({ isGuest }: Props) => {
    const { t } = useTranslation();
    return (
        <Row rowId={'move'} label={t(isGuest ? 'MOVE' : 'LEAVE_ACCOUNT')} description={t(isGuest ? 'MOVE_DESC' : 'LEAVE_ACCOUNT_DESC')} stackOnPhone={true}>
            <RowButton label={t(isGuest ? 'MOVE_BUTTON' : 'LEAVE_ACCOUNT_BUTTON')} href={'#/move'} />
        </Row>
    );
};

export default MoveRow;
