// Copyright (C) 2026 The Noir Authors

import { useEffect, useReducer, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { usePlatform } from 'stremio/common';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { useCore } from 'stremio/core';
import { findProblem, getStart, NEXT, PREVIOUS, readAnswer, reduce } from './signIn';
import type { Step } from './signIn';
import useAppleLogin from './useAppleLogin';
import useFacebookLogin from './useFacebookLogin';

const RESET_PAGE = 'https://www.strem.io/reset-password/';

const useSignIn = () => {
    const core = useCore();
    const { openExternal } = usePlatform();
    const navigate = useNavigate();
    const [query] = useSearchParams();
    const active = useRouteActive();
    const [startFacebook, stopFacebook] = useFacebookLogin();
    const [startApple, stopApple] = useAppleLogin();
    const form = query.get('form');
    const home = query.get('settings') ? '/settings' : '/';
    const [state, send] = useReducer(reduce, form, getStart);
    const { step, email, password, terms, privacy, marketing, busy } = state;
    const stepRef = useRef(step);
    stepRef.current = step;

    useEffect(() => {
        send({ type: 'start', form });
    }, [form]);

    // The page stays under the next one, so it must not keep the password there, nor wait for the browser.
    useEffect(() => {
        if (active) return;
        stopFacebook();
        stopApple();
        send({ type: 'start', form });
    }, [active, form, stopFacebook, stopApple]);

    useEffect(() => {
        const onEvent = (name: string) => {
            if (name !== 'UserAuthenticated') return;
            send({ type: 'start', form });
            if (active) navigate(home);
        };
        const onError = (source: CoreEvent, error: CoreEventError) => {
            if (source.event === 'UserAuthenticated') send({ type: 'refuse', problem: readAnswer(error, stepRef.current) });
        };
        core.on('event', onEvent);
        core.on('error', onError);
        return () => {
            core.off('event', onEvent);
            core.off('error', onError);
        };
    }, [core, active, form, home, navigate]);

    const go = (step: Step) => send({ type: 'go', step });

    const authenticate = (request: object) => {
        core.transport.dispatch({ action: 'Ctx', args: { action: 'Authenticate', args: request } });
    };

    // The person logs in on a page in the browser, and that page gives us what the server wants to see.
    const goOnWith = (answer: Promise<object>) => {
        go('browser');
        answer
            .then(authenticate)
            .catch(() => send({ type: 'refuse', problem: { key: 'SIGN_IN_BROWSER_FAILED', isAnswer: true } }));
    };
    const goOnWithFacebook = () => goOnWith(startFacebook().then(({ email, password }) => ({ type: 'Login', email, password, facebook: true })));
    const goOnWithApple = () => goOnWith(startApple().then(({ token, sub, email, name }) => ({ type: 'Apple', token, sub, email, name })));

    const stopWaiting = () => {
        stopFacebook();
        stopApple();
        go('email');
    };

    const openResetPage = () => openExternal(RESET_PAGE + email);

    const submit = (isEmailValid: boolean) => {
        if (busy) return;

        const problem = findProblem(state, isEmailValid);
        if (problem !== null) {
            send({ type: 'refuse', problem });
        } else if (step === 'password') {
            send({ type: 'send' });
            authenticate({ type: 'Login', email, password });
        } else if (step === 'terms') {
            send({ type: 'send' });
            authenticate({ type: 'Register', email, password, gdpr_consent: { tos: terms, privacy, marketing, from: 'web' } });
        } else if (step === 'guest') {
            navigate('/');
        } else if (step === 'forgot') {
            openResetPage();
            go('reset');
        } else {
            const next = NEXT[step];
            if (next) go(next);
        }
    };

    const previous = PREVIOUS[step];
    const back = previous ? () => go(previous) : null;

    return { state, active, send, go, back, submit, goOnWithFacebook, goOnWithApple, stopWaiting, openResetPage };
};

export default useSignIn;
