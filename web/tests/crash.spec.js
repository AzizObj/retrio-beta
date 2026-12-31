// Copyright (C) 2026 The Noir Authors

const loadSource = require('./loadSource');

const load = (name, mocks) => loadSource(`src/App/Crash/${name}`, mocks);
const Broken = () => null;
const { default: Crash } = load('Crash.tsx', { './Broken': { __esModule: true, default: Broken } });

// What React does with a part that fails, and with new props.
const make = (props) => {
    const crash = new Crash({ children: 'the page', ...props });
    crash.setState = (next) => Object.assign(crash.state, next);
    return {
        fail: (error) => {
            crash.setState(Crash.getDerivedStateFromError(error));
            crash.componentDidCatch(error, { componentStack: '\n at Page' });
        },
        go: (place) => {
            crash.props = { ...crash.props, place };
            crash.setState(Crash.getDerivedStateFromProps(crash.props, crash.state) ?? {});
        },
        show: () => crash.render(),
    };
};

describe('a part of the app that fails', () => {
    it('is shown as long as nothing happens', () => {
        const crash = make({ place: '/' });
        crash.go('/library');
        expect(crash.show()).toBe('the page');
    });

    it('leaves a way out instead of an empty window', () => {
        const crash = make({ place: '/' });
        crash.fail(new Error('no'));
        const { type, props } = crash.show();
        expect(type).toBe(Broken);
        expect(props).toMatchObject({ error: new Error('no'), parts: '\n at Page' });
        props.onRetry();
        expect(crash.show()).toBe('the page');
    });

    it('is forgotten on another page', () => {
        const crash = make({ place: '/' });
        crash.fail(new Error('no'));
        crash.go('/');
        expect(crash.show().type).toBe(Broken);
        crash.go('/library');
        expect(crash.show()).toBe('the page');
    });
});

describe('what is offered when everything fails', () => {
    const kept = new Map();
    beforeEach(() => {
        kept.clear();
        global.sessionStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
    });
    afterEach(() => delete global.sessionStorage);
    const { isAgain } = load('again.ts');

    it('is to clear the data only after the second time', () => {
        expect(isAgain(1e9)).toBe(false);
        expect(isAgain(1e9 + 20000)).toBe(true);
        expect(isAgain(1e9 + 3600000)).toBe(false);
    });

    it('is the same when nothing can be kept', () => {
        global.sessionStorage.getItem = () => { throw new Error('denied'); };
        expect(isAgain(1e9)).toBe(true);
    });
});
