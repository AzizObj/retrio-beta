// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import isPageCovered from 'stremio/common/closesFirst';
import { useCenteredPage } from 'stremio/common/CustomThemes';
import useCutText from 'stremio/common/useCutText';
import { Button } from 'stremio/components';
import BackKey from 'stremio/components/BackKey';
import Moment from 'stremio/components/Moment';
import TapeLine from 'stremio/components/TapeLine';
import Agree from './Agree';
import { EmailLine, PasswordLine } from './AnswerLine';
import type { Step } from './signIn';
import { CUT, LINE, PAGE, TWO_LINES } from './tape';
import useSignIn from './useSignIn';
import styles from './Intro.less';

type Words = { question: string, help?: string, key: string };

const WORDS: Partial<Record<Step, Words>> = {
    'email': { question: 'SIGN_IN_EMAIL', help: 'SIGN_IN_EMAIL_TEXT', key: 'SIGN_IN_NEXT' },
    'password': { question: 'SIGN_IN_PASSWORD', key: 'LOG_IN' },
    'create': { question: 'SIGN_IN_CREATE', help: 'SIGN_IN_CREATE_TEXT', key: 'SIGN_IN_NEXT' },
    'new-password': { question: 'SIGN_IN_NEW_PASSWORD', help: 'SIGN_IN_NEW_PASSWORD_TEXT', key: 'SIGN_IN_NEXT' },
    'terms': { question: 'SIGN_IN_TERMS', help: 'SIGN_IN_TERMS_TEXT', key: 'SIGN_IN_CREATE_MINE' },
    'guest': { question: 'SIGN_IN_TERMS', help: 'SIGN_IN_GUEST_TEXT', key: 'SIGN_IN_LOOK_AROUND' },
    'forgot': { question: 'SIGN_IN_FORGOT', help: 'SIGN_IN_FORGOT_TEXT', key: 'SIGN_IN_OPEN_PAGE' },
};

const CREATE_STEPS: Step[] = ['create', 'new-password', 'terms'];
// What a page asks for first.
const ANSWER = 'input:not([hidden]), [role=checkbox]';
const SECOND_PASSWORD = '[name=confirm-password]';
const TERMS_PAGE = 'https://www.stremio.com/tos';
const PRIVACY_PAGE = 'https://www.stremio.com/privacy';

const Intro = () => {
    const { t } = useTranslation();
    const { state, active, send, go, back, submit, goOnWithFacebook, goOnWithApple, stopWaiting, openResetPage } = useSignIn();
    const { step, email, password, again, terms, privacy, marketing, problem, busy } = state;
    const formRef = useRef<HTMLFormElement>(null);
    const words = WORDS[step];
    const question = words ? t(words.question) : '';
    const questionRef = useCutText<HTMLHeadingElement>(question);
    useCenteredPage();

    const focusOn = (selector: string) => formRef.current?.querySelector<HTMLElement>(selector)?.focus();

    useEffect(() => {
        if (active) focusOn(ANSWER);
    }, [active, step]);

    useEffect(() => {
        if (problem !== null) focusOn(problem.key === 'PASSWORDS_NOMATCH' ? SECOND_PASSWORD : ANSWER);
    }, [problem]);

    const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        // Enter after the first of the two goes on to the second.
        if (step === 'new-password' && password !== '' && again === '') focusOn(SECOND_PASSWORD);
        else submit(event.currentTarget.checkValidity());
    };

    // On the window: after a click beside the lines nothing in the page has the focus.
    const backRef = useRef(back);
    backRef.current = back;
    useEffect(() => {
        if (!active) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || backRef.current === null || isPageCovered()) return;
            event.preventDefault();
            event.stopPropagation();
            backRef.current();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [active]);

    if (step === 'browser' || step === 'reset') {
        const isReset = step === 'reset';
        return (
            <div className={classNames(styles['intro'], styles['browser'])}>
                <Moment
                    key={step}
                    face={isReset ? require('stremio/components/Moment/art/waiting.svg') : undefined}
                    title={t(isReset ? 'SIGN_IN_RESET' : 'SIGN_IN_BROWSER')}
                    text={t(isReset ? 'SIGN_IN_RESET_TEXT' : 'SIGN_IN_BROWSER_TEXT')}
                    isLarge={true}
                    action={isReset ? { label: t('SIGN_IN_RESET_BACK'), onClick: () => go('password'), isMain: true } : { label: t('BUTTON_CANCEL'), onClick: stopWaiting }}
                    other={isReset ? { label: t('SIGN_IN_OPEN_AGAIN'), onClick: openResetPage } : null}
                />
            </div>
        );
    }

    const isRefused = problem?.isAnswer === true;
    const tape = step === 'new-password' ? TWO_LINES : step === 'password' && isRefused ? CUT : LINE;
    const mainKey = busy ? t('AUTHENTICATING') : step === 'password' && isRefused ? t('SIGN_IN_TRY_AGAIN') : t(words!.key);
    const onEmail = (value: string) => send({ type: 'write', field: 'email', value });
    const onPassword = (value: string) => send({ type: 'write', field: 'password', value });
    const isHigh = step === 'new-password' || step === 'terms' || step === 'guest';

    const secondKeys: Partial<Record<Step, { label: string, to: Step }>> = {
        'email': { label: 'SIGN_IN_CREATE_ONE', to: 'create' },
        'password': { label: 'SIGN_IN_FORGOT_IT', to: 'forgot' },
        'create': { label: 'SIGN_IN_HAVE_ONE', to: 'email' },
        'forgot': { label: 'BUTTON_CANCEL', to: 'password' },
    };
    const secondKey = secondKeys[step];

    return (
        <div className={styles['intro']}>
            <div className={classNames(styles['scene'], { [styles['cut']]: tape === CUT })}>
                <TapeLine className={styles['tape']} viewBox={PAGE} paths={tape} />
                <img className={styles['stamp']} src={require('/assets/images/retrio-stamp.svg')} alt={'Retrio'} />
                <form key={step} ref={formRef} className={styles['form']} noValidate={true} onSubmit={onSubmit}>
                    <div className={classNames(styles['head'], { [styles['high']]: isHigh })}>
                        <h1 ref={questionRef} className={styles['question']}>{question}</h1>
                        {
                            step === 'password' ?
                                <p className={styles['help']}>
                                    <bdi className={styles['email']}>{email}</bdi>
                                    <Button className={styles['link']} activateOnSpace={true} onClick={() => go('email')}>{t('SIGN_IN_NOT_YOU')}</Button>
                                </p>
                                :
                                <p className={styles['help']}>{t(words!.help!)}</p>
                        }
                    </div>
                    <div className={classNames(styles['answers'], { [styles['agreements']]: step === 'terms' || step === 'guest', [styles['two']]: step === 'new-password' })}>
                        {step === 'email' || step === 'create' || step === 'forgot' ? <EmailLine name={'email'} label={question} value={email} onChange={onEmail} /> : null}
                        {/* So a password manager knows whose password it is. */}
                        {step === 'password' || step === 'new-password' ? <input type={'email'} name={'email'} autoComplete={'username'} value={email} readOnly={true} hidden={true} /> : null}
                        {step === 'password' ? <PasswordLine name={'password'} label={question} value={password} onChange={onPassword} /> : null}
                        {
                            step === 'new-password' ?
                                <>
                                    <PasswordLine name={'password'} label={question} value={password} isNew={true} onChange={onPassword} />
                                    <PasswordLine name={'confirm-password'} label={t('SIGN_IN_ONCE_MORE')} note={t('SIGN_IN_ONCE_MORE')} value={again} isNew={true} onChange={(value) => send({ type: 'write', field: 'again', value })} />
                                </>
                                :
                                null
                        }
                        {step === 'terms' || step === 'guest' ? <Agree label={t('SIGN_IN_AGREE_TERMS')} link={{ label: t('SIGN_IN_READ_TERMS'), href: TERMS_PAGE }} checked={terms} onToggle={() => send({ type: 'agree', to: 'terms' })} /> : null}
                        {step === 'terms' ? <Agree label={t('SIGN_IN_AGREE_PRIVACY')} link={{ label: t('SIGN_IN_READ_PRIVACY'), href: PRIVACY_PAGE }} checked={privacy} onToggle={() => send({ type: 'agree', to: 'privacy' })} /> : null}
                        {step === 'terms' ? <Agree label={t('SIGN_IN_AGREE_NEWS')} checked={marketing} onToggle={() => send({ type: 'agree', to: 'marketing' })} /> : null}
                    </div>
                    <div className={styles['foot']}>
                        <div className={styles['problem']} role={'alert'}>
                            {
                                problem ?
                                    <>
                                        <Icon className={styles['icon']} name={'warning'} />
                                        <span dir={problem.key ? undefined : 'auto'}>{problem.key ? t(problem.key) : problem.text}</span>
                                    </>
                                    :
                                    null
                            }
                        </div>
                        <div className={styles['keys']}>
                            <button className={classNames(styles['key'], styles['main'], { 'disabled': busy })} type={'submit'} disabled={busy}>{mainKey}</button>
                            {secondKey ? <Button className={styles['key']} activateOnSpace={true} onClick={() => go(secondKey.to)}>{t(secondKey.label)}</Button> : null}
                            {CREATE_STEPS.includes(step) ? <span className={styles['count']}>{t('SIGN_IN_STEP', { number: CREATE_STEPS.indexOf(step) + 1, total: CREATE_STEPS.length })}</span> : null}
                        </div>
                        {
                            step === 'email' ?
                                <div className={styles['others']}>
                                    <span>{t('SIGN_IN_GO_ON_WITH')}</span>
                                    <Button className={styles['link']} activateOnSpace={true} onClick={goOnWithFacebook}>Facebook</Button>
                                    <Button className={styles['link']} activateOnSpace={true} onClick={goOnWithApple}>Apple</Button>
                                    <Button className={classNames(styles['link'], styles['guest'])} activateOnSpace={true} onClick={() => go('guest')}>{t('SIGN_IN_GUEST')}</Button>
                                </div>
                                :
                                null
                        }
                    </div>
                </form>
            </div>
            {back ? <BackKey onClick={back} /> : null}
        </div>
    );
};

export default Intro;
