// Copyright (C) 2026 The Noir Authors

import { useEffect } from 'react';
import { usePlatform } from 'stremio/common';

const describe = (error: unknown) => error instanceof Error ? error.stack ?? error.message : String(error);

// What goes wrong in the page is written to the log of the desktop app, which stays on this computer.
const useErrorLog = () => {
    const { shell: { send } } = usePlatform();

    useEffect(() => {
        // Without an error it is only a warning of the browser.
        const onError = ({ error }: ErrorEvent) => {
            if (error) send('web-error', describe(error));
        };
        const onRejection = ({ reason }: PromiseRejectionEvent) => send('web-error', describe(reason));
        window.addEventListener('error', onError);
        window.addEventListener('unhandledrejection', onRejection);
        return () => {
            window.removeEventListener('error', onError);
            window.removeEventListener('unhandledrejection', onRejection);
        };
    }, [send]);
};

export default useErrorLog;
