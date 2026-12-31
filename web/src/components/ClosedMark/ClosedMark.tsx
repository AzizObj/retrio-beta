// Copyright (C) 2026 The Noir Authors

import React from 'react';
import Icon from '@stremio/stremio-icons/react';
import styles from './ClosedMark.less';

// Beside a profile that the account has no room for.
const ClosedMark = () => <Icon className={styles['mark']} name={'lock'} />;

export default ClosedMark;
