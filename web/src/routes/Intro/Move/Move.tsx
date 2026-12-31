// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useId, useRef } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { useCenteredPage } from 'stremio/common/CustomThemes';
import isPageCovered from 'stremio/common/closesFirst';
import { FROM, NOTHING, addUp, countTitles, isOwn } from 'stremio/common/Moving';
import type { Chosen } from 'stremio/common/Moving';
import useCutText from 'stremio/common/useCutText';
import { Button } from 'stremio/components';
import BackKey from 'stremio/components/BackKey';
import Moment from 'stremio/components/Moment';
import TapeLine from 'stremio/components/TapeLine';
import { EmailLine, PasswordLine } from '../AnswerLine';
import { CUT, LINE, PAGE } from '../tape';
import introStyles from '../Intro.less';
import Homes from './Homes';
import Numbers from './Numbers';
import Outcome from './Outcome';
import Pin from './Pin';
import Who from './Who';
import sayLost from './sayLost';
import sayNames from './sayNames';
import { isClosed } from './useGuests';
import useMove from './useMove';

// What each page asks, says about it, and calls its key.
type Page = 'from' | 'email' | 'password' | 'account' | 'who' | 'pin' | 'found' | 'empty' | 'browser' | 'result';
const WORDS: Record<Exclude<Page, 'browser' | 'result'>, { question: string, help?: string, key: string }> = {
    from: { question: 'MOVE_FROM', help: 'MOVE_FROM_TEXT', key: '' },
    email: { question: 'MOVE_EMAIL', help: 'MOVE_EMAIL_TEXT', key: 'SIGN_IN_NEXT' },
    password: { question: 'SIGN_IN_PASSWORD', key: 'MOVE_LOOK' },
    account: { question: 'LEAVE_ACCOUNT', help: 'LEAVE_ACCOUNT_DESC', key: 'MOVE_LOOK' },
    who: { question: 'MOVE_WHO', help: 'MOVE_WHO_TEXT', key: 'SIGN_IN_NEXT' },
    pin: { question: 'MOVE_WHO_PIN', help: 'MOVE_WHO_PIN_TEXT', key: 'SIGN_IN_NEXT' },
    found: { question: 'MOVE_FOUND', help: 'MOVE_FOUND_TEXT', key: 'MOVE_BUTTON' },
    empty: { question: 'MOVE_EMPTY', help: 'MOVE_EMPTY_TEXT', key: 'MOVE_ANOTHER' },
};

const ALONE = { question: 'MOVE_WHO_ALONE', help: 'MOVE_WHO_ALONE_TEXT', key: 'SIGN_IN_NEXT' };

const countOne = ({ titles, addons }: Pick<Chosen, 'titles' | 'addons'>) => ({ ...countTitles(titles), addons: addons.filter(isOwn).length });

// The way of a library from another app to this device: where is it, who are you there, who comes with you, this is what comes
// along, and it is here.
const Move = () => {
    const { t: translate, i18n } = useTranslation();
    const { auth, hasProfiles, withOthers, guests, isMineClosed, asked, others, from, state, active, chosen, result, setFrom, send, submit, goOnWithFacebook, goOnWithApple, pressGuest, typePin, goOn, move, startAnew, back } = useMove();
    const { step, email, password, problem, busy } = state;
    const t = (key: string, words: object = {}) => translate(key, { from: FROM[from ?? 'stremio'], ...words });
    const formRef = useRef<HTMLFormElement>(null);
    const id = useId();
    useCenteredPage();

    const everybody = chosen === null || others === null ? null : [chosen, ...others.map(({ chosen }) => chosen)];
    const counts = everybody === null ? null : addUp(everybody.map(countOne));
    // Somebody who is signed in has a library here as well, so an empty account is no reason to stop.
    const hasNothing = counts !== null && Object.values(counts).every((count) => count === 0);
    const isEmpty = hasNothing && auth === null;
    const getPage = () => {
        if (result !== null) return 'result';
        if (counts !== null) return isEmpty ? 'empty' : 'found';
        if (chosen !== null) return asked !== null ? 'pin' : 'who';
        if (auth !== null) return 'account';
        return from === null ? 'from' : step;
    };
    const page = getPage() as Page;
    // Nobody else is there to be chosen, so it is about their PIN only.
    const isAlone = page === 'who' && guests.length === 1;
    const words = page === 'browser' || page === 'result' ? null : isAlone ? ALONE : WORDS[page];
    const question = words === null ? '' : t(hasNothing ? 'MOVE_EMPTY' : words.question, { name: sayNames(i18n.language, asked === null ? [] : [asked.name]) });
    const questionRef = useCutText<HTMLHeadingElement>(question);

    const focus = () => {
        if (active) formRef.current?.querySelector<HTMLElement>('input:not([hidden]), [type=submit], [data-first]')?.focus();
    };
    useEffect(focus, [active, page]);
    // When it is gone again, they are in the middle of something.
    useEffect(() => {
        if (problem !== null) focus();
    }, [problem]);

    const backRef = useRef(back);
    backRef.current = back;
    useEffect(() => {
        if (!active) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || isPageCovered()) return;
            event.preventDefault();
            event.stopPropagation();
            backRef.current();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [active]);

    if (result !== null) return <Outcome result={result} onAgain={startAnew} />;

    if (words === null) {
        return (
            <div className={classNames(introStyles['intro'], introStyles['browser'])}>
                <Moment
                    title={t(busy ? 'MOVE_READING' : 'SIGN_IN_BROWSER')}
                    text={busy ? undefined : t('MOVE_BROWSER_TEXT')}
                    isLarge={true}
                    action={{ label: t('BUTTON_CANCEL'), onClick: startAnew }}
                />
            </div>
        );
    }

    const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (page === 'pin' || page === 'from') return;
        if (page === 'who') goOn();
        else if (chosen === null) submit(event.currentTarget.checkValidity());
        else if (isEmpty) startAnew();
        else move(chosen);
    };

    const isRefused = problem?.isAnswer === true && (page === 'password' || page === 'account');
    const isStaying = page === 'found' && auth !== null;
    const mainKey = busy ? page === 'found' ? 'MOVE_MOVING' : 'MOVE_READING' : isRefused ? 'SIGN_IN_TRY_AGAIN' : isStaying ? 'LEAVE_ACCOUNT_BUTTON' : words.key;

    // One press on either of these pages leaves the account behind, so what that means stands there before it.
    const isLeaving = isStaying || (page === 'account' && isRefused);
    const lost = everybody === null ? null : sayLost(t, i18n.language, addUp(everybody.map(({ lost }) => lost)));
    const staying = guests.filter(({ isMine, isComing }) => !isMine && !isComing).map(({ name }) => name);
    // The rest of what stays behind stands in the warning.
    const isOnlyLost = isEmpty && lost !== null;
    const isEmptyProfile = isEmpty && lost === null && chosen?.source === 'profile' && !withOthers;
    const help = [
        isLeaving ? t('LEAVE_ACCOUNT_CONSEQUENCE') : isOnlyLost ? null : t(isEmptyProfile ? 'MOVE_EMPTY_PROFILE' : words.help ?? ''),
        page === 'who' && !isAlone && guests.some(isClosed) ? t('MOVE_WHO_LOCKED') : null,
        (page === 'found' || page === 'empty') && staying.length > 0 ? t('MOVE_WHO_LEFT', { names: sayNames(i18n.language, staying) }) : null,
        isLeaving && isMineClosed ? t('MOVE_WHO_NO_PIN') : null,
        isLeaving && hasProfiles && !(withOthers && page === 'found') ? t('LEAVE_ACCOUNT_PROFILE') : null,
        chosen?.source === 'profile' && !withOthers && auth === null && !isEmptyProfile ? t('MOVE_MAIN_PROFILE') : null,
    ].filter((sentence) => sentence !== null);
    // Where nobody types, the focus begins on the key. Whoever hears the page has to hear what the key is about as well.
    const about = page === 'email' || page === 'password' ? undefined : `${id}help ${id}answers`;
    const warning = problem !== null ? problem.key ? t(problem.key) : problem.text : lost !== null ? t('MOVE_LOST', { lost }) : null;

    return (
        <div className={introStyles['intro']}>
            <div className={classNames(introStyles['scene'], { [introStyles['cut']]: isRefused })}>
                <TapeLine className={introStyles['tape']} viewBox={PAGE} paths={isRefused ? CUT : LINE} />
                <img className={introStyles['stamp']} src={require('/assets/images/retrio-stamp.svg')} alt={'Retrio'} />
                <form key={page} ref={formRef} className={introStyles['form']} noValidate={true} onSubmit={onSubmit} aria-labelledby={`${id}question`}>
                    {/* Everything that has to be known before the press can take four lines. */}
                    <div className={classNames(introStyles['head'], { [introStyles['high']]: isLeaving && help.length > 2 })}>
                        <h1 ref={questionRef} id={`${id}question`} className={introStyles['question']}>{question}</h1>
                        {
                            page === 'password' ?
                                <p className={introStyles['help']}>
                                    <bdi className={introStyles['email']}>{email}</bdi>
                                    <Button className={introStyles['link']} activateOnSpace={true} onClick={startAnew}>{t('SIGN_IN_NOT_YOU')}</Button>
                                </p>
                                :
                                <p id={`${id}help`} className={introStyles['help']}>{help.join(' ')}</p>
                        }
                    </div>
                    <div id={`${id}answers`} className={introStyles['answers']}>
                        {page === 'from' ? <Homes onChoose={setFrom} /> : null}
                        {page === 'email' ? <EmailLine name={'email'} label={question} value={email} onChange={(value) => send({ type: 'write', field: 'email', value })} /> : null}
                        {/* So a password manager knows whose password it is. */}
                        {page === 'password' ? <input type={'email'} name={'email'} autoComplete={'username'} value={email} readOnly={true} hidden={true} /> : null}
                        {page === 'password' ? <PasswordLine name={'password'} label={question} value={password} onChange={(value) => send({ type: 'write', field: 'password', value })} /> : null}
                        {page === 'account' ? <div className={introStyles['answer']}><bdi>{auth?.user.email}</bdi></div> : null}
                        {page === 'who' ? <Who guests={guests} onPress={pressGuest} /> : null}
                        {page === 'pin' ? <Pin label={question} busy={busy} isRefused={problem !== null} describedBy={`${id}help`} onPin={typePin} /> : null}
                        {page === 'found' && counts !== null && everybody !== null ? <Numbers {...counts} profiles={everybody.length} /> : null}
                    </div>
                    <div className={introStyles['foot']}>
                        <div className={introStyles['problem']} role={'alert'}>
                            {
                                warning ?
                                    <>
                                        <Icon className={introStyles['icon']} name={'warning'} />
                                        <span dir={problem?.text ? 'auto' : undefined}>{warning}</span>
                                    </>
                                    :
                                    null
                            }
                        </div>
                        <div className={introStyles['keys']}>
                            {/* The fourth number of a PIN is enough, and so is the press on where somebody comes from. */}
                            {page === 'pin' || page === 'from' ? null : <button className={classNames(introStyles['key'], introStyles['main'], { 'disabled': busy })} type={'submit'} disabled={busy} aria-describedby={about}>{t(mainKey)}</button>}
                            {/* Without a connection the library that is on this device already is enough to go on. */}
                            {page === 'account' && isRefused ? <Button className={introStyles['key']} activateOnSpace={true} aria-describedby={about} onClick={() => move(NOTHING)}>{t('MOVE_ONLY_HERE')}</Button> : null}
                            {page === 'found' || page === 'who' || page === 'pin' ? <Button className={introStyles['key']} activateOnSpace={true} onClick={page === 'pin' ? back : startAnew}>{t('BUTTON_CANCEL')}</Button> : null}
                        </div>
                        {
                            page === 'email' && from === 'stremio' ?
                                <div className={introStyles['others']}>
                                    <span>{t('SIGN_IN_GO_ON_WITH')}</span>
                                    <Button className={introStyles['link']} activateOnSpace={true} onClick={goOnWithFacebook}>Facebook</Button>
                                    <Button className={introStyles['link']} activateOnSpace={true} onClick={goOnWithApple}>Apple</Button>
                                </div>
                                :
                                null
                        }
                    </div>
                </form>
            </div>
            <BackKey onClick={back} />
        </div>
    );
};

export default Move;
