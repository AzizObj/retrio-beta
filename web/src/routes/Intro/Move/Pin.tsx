// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useState } from 'react';
import { PinCode } from 'stremio/components';
import styles from './Who.less';

type Props = {
    label: string,
    busy: boolean,
    isRefused: boolean,
    // What says more about it.
    describedBy: string,
    onPin: (pin: string) => void,
};

const LENGTH = 4;

const Pin = ({ label, busy, isRefused, describedBy, onPin }: Props) => {
    const [pin, setPin] = useState('');

    // It was not that one, so the boxes are empty again.
    useEffect(() => {
        if (isRefused) setPin('');
    }, [isRefused]);

    // The fourth number is enough.
    const onChange = (pin: string) => {
        if (busy) return;
        setPin(pin);
        if (pin.length === LENGTH) onPin(pin);
    };

    return <PinCode className={styles['pin']} label={label} value={pin} autoFocus={true} disabled={busy} isRefused={isRefused} describedBy={describedBy} onChange={onChange} />;
};

export default Pin;
