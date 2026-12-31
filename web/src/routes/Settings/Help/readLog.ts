// Copyright (C) 2026 The Noir Authors

const TIMEOUT = 2000;

// The last lines of the log of the desktop app. Empty in a browser, or when the app does not answer.
const readLog = ({ active, on, off, send }: Shell) => new Promise<string>((resolve) => {
    if (!active) {
        resolve('');
        return;
    }
    const finish = (text: unknown) => {
        clearTimeout(timer);
        off('log', finish);
        resolve(typeof text === 'string' ? text : '');
    };
    const timer = setTimeout(() => finish(''), TIMEOUT);
    on('log', finish);
    send('read-log');
});

export default readLog;
