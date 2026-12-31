// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const open = () => {
    let state = false;
    const react = { useState: () => [state, (next) => { state = next; }], useMemo: (make) => make() };
    const { hoverProps } = loadSource('src/common/useHover.ts', { react }).default();
    const inside = {};
    const element = { contains: (target) => target === inside };
    return {
        over: (pointerType, target = inside) => hoverProps.onPointerOver({ pointerType, currentTarget: element, target }),
        leave: () => hoverProps.onPointerLeave(),
        isHovered: () => state,
    };
};

describe('whether the mouse is over an element', () => {
    it('is for a mouse and a pen, until they leave', () => {
        const card = open();
        for (const pointer of ['mouse', 'pen']) {
            card.over(pointer);
            expect(card.isHovered()).toBe(true);
            card.leave();
            expect(card.isHovered()).toBe(false);
        }
    });

    it('is never for a finger', () => {
        const card = open();
        card.over('touch');
        expect(card.isHovered()).toBe(false);
    });

    it('ends on what is drawn from inside the element elsewhere on the page', () => {
        const card = open();
        card.over('mouse');
        card.over('mouse', {});
        expect(card.isHovered()).toBe(false);
    });
});
