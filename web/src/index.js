// Copyright (C) 2017-2023 Smart code 203358507

if (typeof process.env.SENTRY_DSN === 'string') {
    const Sentry = require('@sentry/browser');
    Sentry.init({ dsn: process.env.SENTRY_DSN });
}

const Bowser = require('bowser');
const browser = Bowser.parse(window.navigator?.userAgent || '');
if (browser?.platform?.type === 'desktop') {
    document.querySelector('meta[name="viewport"]')?.setAttribute('content', '');
}

const { undoLeftovers } = require('./common/OnDevice/onDevice');
const { prepareSync } = require('./common/Sync/sync');

// Every part of the app reads what is saved as soon as it is loaded. So what other devices changed comes in before that.
const open = () => require('./open');
undoLeftovers();
const sync = prepareSync();
if (sync === null) open();
else sync.then(open);
