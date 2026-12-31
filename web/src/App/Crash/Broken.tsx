// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform } from 'stremio/common/Platform';
import Moment from 'stremio/components/Moment';
import { isAgain } from './again';
import useClearData from './useClearData';
import styles from './Broken.less';

type Props = {
    error: unknown,
    parts: string,
    isWhole?: boolean,
    // Whoever has one page tries that one again.
    onRetry?: () => void,
};

const describe = (error: unknown) => error instanceof Error ? error.stack ?? error.message : String(error);

const isHome = () => ['', '#', '#/'].includes(location.hash);

const openAgain = () => {
    history.replaceState(null, '', '#/');
    location.reload();
};

const Broken = ({ error, parts, isWhole = false, onRetry }: Props) => {
    const { t } = useTranslation();
    const { shell: { send } } = usePlatform();
    const [comesBack] = React.useState(() => isWhole && isAgain());
    const { clear, isWithoutCopy } = useClearData();

    React.useEffect(() => {
        // The desktop app waits for the page behind its picture.
        window.finishBoot?.(true);
        send('app-ready');
    }, [send]);
    React.useEffect(() => {
        // The parts come a moment later.
        if (parts !== '') send('web-error', `${describe(error)}\nIn:${parts}`);
    }, [send, error, parts]);

    const text = comesBack ? t(isWithoutCopy ? 'CRASH_NO_COPY' : 'CRASH_AGAIN_TEXT') : t(isWhole ? 'CRASH_APP_TEXT' : 'CRASH_PAGE_TEXT');
    const other = isWhole ?
        comesBack ? { label: t(isWithoutCopy ? 'CRASH_CLEAR_ANYWAY' : 'CLEAR_DATA'), onClick: clear } : null
        :
        isHome() ? { label: t('CRASH_OPEN_AGAIN'), onClick: openAgain } : { label: t('CRASH_HOME'), href: '#/' };
    return (
        <div className={styles['broken']}>
            <Moment
                title={t(isWhole ? 'CRASH_APP' : 'CRASH_PAGE')}
                text={text}
                action={{ label: t(isWhole ? 'CRASH_OPEN_AGAIN' : 'TRY_AGAIN'), onClick: isWhole ? openAgain : onRetry, isMain: true }}
                other={other}
                isLarge={true}
            />
        </div>
    );
};

export default Broken;
