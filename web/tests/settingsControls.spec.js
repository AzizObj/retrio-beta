// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const loadSource = require('./loadSource');

const Button = (props) => {
    const rest = { ...props };
    delete rest['activateOnSpace'];
    return React.createElement('button', rest);
};
const MultiselectMenu = (props) => React.createElement('div', { 'data-menu': true }, JSON.stringify(props));
const mocks = {
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    '@stremio/stremio-icons/react': { __esModule: true, default: () => null },
    'stremio/components/Button': { __esModule: true, default: Button },
    'stremio/components/MultiselectMenu': { __esModule: true, default: MultiselectMenu },
};
const { Choice, KeySwitch, More } = loadSource('src/routes/Settings/components/Control/index.ts', mocks);

const options = (...labels) => labels.map((label, index) => ({ label, value: index }));
const draw = (type, props) => renderToStaticMarkup(React.createElement(type, { label: 'Name', onSelect: () => undefined, ...props }));

describe('the controls of the settings', () => {
    it('draws one of a few as a dial, with the needle on the chosen one', () => {
        const html = draw(Choice, { options: options('Small', 'Medium', 'Large'), value: 1 });
        expect(html).toContain('role="radiogroup"');
        expect(html.match(/role="radio"/g)).toHaveLength(3);
        expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
        expect(html).toContain('--station:1');
        expect(html).not.toContain('data-menu');
    });

    it('draws one of many, or of long names, as a window', () => {
        expect(draw(Choice, { options: options('1', '2', '3', '4', '5', '6'), value: 0 })).toContain('data-menu');
        expect(draw(Choice, { options: options('A name that is quite long', 'Another long name'), value: 0 })).toContain('data-menu');
    });

    it('draws a value that is not one of the options in a window, with its title', () => {
        const html = draw(Choice, { options: options('Choose', 'Default'), title: 'trial.conf' });
        expect(html).toContain('data-menu');
        expect(html).toContain('trial.conf');
    });

    it('draws a wide dial whatever the options are called', () => {
        expect(draw(Choice, { wide: true, options: options('Small · 90%', 'Standard · 100%', 'Comfortable · 110%', 'Large · 125%', 'Extra large · 140%', 'For a TV · 160%'), value: 2 })).toContain('role="radiogroup"');
    });

    it('says in words and to a reader whether a key is on', () => {
        const on = draw(KeySwitch, { checked: true });
        expect(on).toContain('role="switch"');
        expect(on).toContain('aria-checked="true"');
        expect(on).toContain('SETTINGS_ON');
        expect(draw(KeySwitch, { checked: false })).toContain('SETTINGS_OFF');
    });

    it('keeps what few people change behind one line that says what it is', () => {
        const html = renderToStaticMarkup(React.createElement(More, { label: 'Colors', rowIds: ['color'] }, 'the rest'));
        expect(html).toContain('Colors');
        expect(html).toContain('aria-expanded="false"');
        expect(html).not.toContain('the rest');
    });
});
