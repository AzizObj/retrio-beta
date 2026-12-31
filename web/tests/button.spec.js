// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { StaticRouter } = require('react-router-dom/server');
const { default: Button } = require('./loadSource')('src/components/Button/Button.tsx');

const press = () => { /* empty */ };
const draw = (props) => renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' }, React.createElement(Button, props, 'Play')));

describe('a button of the app', () => {
    it('says that it is a button', () => {
        expect(draw({ onClick: press })).toMatch(/^<div [^>]*role="button"/);
    });

    it('is a link when it leads somewhere', () => {
        for (const href of ['#/settings', 'https://example.com']) {
            const html = draw({ href, onClick: press });
            expect(html).toMatch(/^<a /);
            expect(html).not.toContain('role=');
        }
    });

    it('says nothing when nothing happens on a press', () => {
        expect(draw({})).not.toContain('role=');
    });

    it('is passed by the keyboard and the gamepad while it is off', () => {
        const html = draw({ disabled: true, tabIndex: 0, onClick: press });
        expect(html).toContain('tabindex="-1"');
        expect(html).toContain('aria-disabled="true"');
        expect(html).toContain('data-gamepad-skip');
        expect(draw({ onClick: press })).toContain('tabindex="0"');
    });

    it('keeps the role that it was given', () => {
        expect(draw({ role: 'group', onClick: press })).toContain('role="group"');
    });
});
