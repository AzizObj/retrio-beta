// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const loadSource = require('./loadSource');
const { default: Tape } = loadSource('src/components/Tape/index.tsx', { './tape-handle.svg': 'tape-handle.svg' });

const draw = (props) => renderToStaticMarkup(React.createElement(Tape, { progress: 0.25, ...props }));

describe('the cassette on the tape', () => {
    it('is where the film is', () => {
        expect(draw({})).toContain('translateX(25%)');
        expect(draw({ pointed: null })).toContain('translateX(25%)');
    });

    it('goes with the mouse, and the played part stays', () => {
        const html = draw({ pointed: 0.8 });
        expect(html).toContain('translateX(80%)');
        expect(html).not.toContain('translateX(25%)');
        expect(html).toContain('scaleX(0.25)');
        expect(draw({ pointed: 0 })).toContain('translateX(0%)');
        expect(draw({ pointed: 7 })).toContain('translateX(100%)');
    });
});
