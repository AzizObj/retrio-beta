// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const loadSource = require('./loadSource');

const translations = loadSource('src/common/Sync/translations.ts').default;

const show = (problem) => {
    const { default: SyncRow } = loadSource('src/routes/Settings/Account/SyncRow.tsx', {
        'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
        'stremio/common': { useSettings: () => [{}, () => {}], useToast: () => ({ show: () => {} }) },
        'stremio/common/People': { room: {} },
        'stremio/common/Sync': { useSync: () => ({ folder: null, problem }), getCode: () => null },
        'stremio/components/TextInput': { default: () => null },
        '../components': {
            Row: ({ description, children }) => React.createElement(React.Fragment, null, description, children),
            RowButton: ({ label }) => ` ${label}`,
        },
    });
    return renderToStaticMarkup(React.createElement(SyncRow)).split(' ');
};

describe('the row of the sync', () => {
    it('takes a server that does not answer for what it is, and asks nothing of the person', () => {
        expect(show('server')).toEqual(['SYNC_NO_SERVER', 'SYNC_STOP']);
    });

    it('lets a folder that is not there, or a code that does not fit, be chosen again', () => {
        expect(show('folder')).toEqual(['SYNC_NO_FOLDER', 'SYNC_STOP', 'TRY_AGAIN', 'SYNC_CHOOSE_AGAIN']);
        expect(show('code')).toEqual(['SYNC_NO_CODE', 'SYNC_STOP', 'SYNC_CHOOSE_AGAIN']);
    });

    it('has the same words in both languages', () => {
        expect(Object.keys(translations['ar-AR'])).toEqual(Object.keys(translations['en-US']));
    });
});
