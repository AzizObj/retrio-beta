// Copyright (C) 2026 The Noir Authors

import { useEffect, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useProfile } from 'stremio/common';
import { getGravatarHashFromUrl } from 'stremio/common/gravatar';
import { finishFirstStart } from 'stremio/common/FirstStart';
import { startMoving, takeResult, visitAccount, visitNuvio, visitOwnAccount } from 'stremio/common/Moving';
import type { AccountError, AccountProfile, Chosen, From, SignIn, Visit } from 'stremio/common/Moving';
import { MAX_PEOPLE, PERSON, usePeople } from 'stremio/common/People';
import type { Own } from 'stremio/common/People';
import { useProfiles } from 'stremio/common/useProfiles';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import { findProblem, getStart, readAnswer, reduce } from '../signIn';
import useAppleLogin from '../useAppleLogin';
import useFacebookLogin from '../useFacebookLogin';
import useGuests, { isClosed, prepare, toOther, toOwn, type Coming, type Guest } from './useGuests';

const toAccountProfile = ({ _id, name, avatar, gravatar, hasPin, canManageAddons, isMaster }: UserProfile): AccountProfile => ({
    id: _id,
    name,
    avatar: avatar ?? null,
    gravatarHash: getGravatarHashFromUrl(gravatar),
    hasPin,
    canManageAddons,
    isMain: isMaster === true,
});

// With nobody to choose, and no PIN to type, nobody is asked who comes along.
const isQuestion = (guests: Guest[]) => guests.length > 1 || guests.some(({ hasPin }) => hasPin);

// The app does not sign in here. It reads the account once, shows what it found, and starts anew with it.
const useMove = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const active = useRouteActive();
    const { auth, addons, settings } = useProfile();
    const { accountProfiles } = useProfiles();
    const { own } = usePeople();
    const { guests, asked, coming, hasRoom, setGuests, setAsked, press, open } = useGuests();
    // The others live next to the first person of this device, and only the main profile of an account opens them.
    const withOthers = PERSON === null && !auth?.user.parent_id;
    const [startFacebook, stopFacebook] = useFacebookLogin();
    const [startApple, stopApple] = useAppleLogin();
    const [state, send] = useReducer(reduce, null, getStart);
    // Null until somebody says where their library is. Whoever is signed in has said it already.
    const home = auth !== null ? 'stremio' : null;
    const [from, setFrom] = useState<From | null>(home);
    const [chosen, setChosen] = useState<Chosen | null>(null);
    // Null until it is settled who comes along.
    const [others, setOthers] = useState<Coming[] | null>(null);
    // What the last start did with it. It is told once.
    const [result, setResult] = useState(takeResult);
    // An answer that comes after the person left the page is for nobody.
    const turn = useRef(0);
    const account = useRef<Visit | null>(null);
    const reader = useRef(new AbortController());
    const { step, email, password, busy } = state;

    const leave = () => {
        reader.current.abort();
        reader.current = new AbortController();
        account.current?.leave();
        account.current = null;
        return ++turn.current;
    };

    const startAnew = () => {
        leave();
        stopFacebook();
        stopApple();
        setChosen(null);
        setGuests([]);
        setAsked(null);
        setOthers(null);
        setResult(null);
        send({ type: 'start', form: null });
    };

    // The page stays under the next one, so it must not keep the password there, nor a whole library.
    useEffect(() => {
        if (active) return;
        startAnew();
    }, [active]);
    // Somebody can sign in or out in between.
    useEffect(() => {
        if (!active) setFrom(home);
    }, [active, home]);
    useEffect(() => {
        window.addEventListener('pagehide', leave);
        return () => {
            window.removeEventListener('pagehide', leave);
            leave();
        };
    }, []);

    const toGuests = (profiles: AccountProfile[]): Guest[] => {
        const mine = profiles.find(({ id, isMain }) => auth !== null ? id === auth.user._id : isMain);
        const all = profiles.map((profile) => {
            const isMine = profile === mine;
            // Whoever is somebody here already keeps the PIN that they have.
            const hasPin = profile.hasPin && !(isMine && (auth === null || PERSON !== null));
            return { ...profile, hasPin, isMine, isComing: isMine || !hasPin, pin: null };
        });
        return withOthers && mine !== undefined ? all : all.filter(({ isMine }) => isMine);
    };

    const read = async (start: (away: AbortSignal) => Promise<Visit>) => {
        const mine = leave();
        const { signal } = reader.current;
        send({ type: 'send' });
        try {
            const visit = await start(signal);
            if (mine !== turn.current) {
                visit.leave();
                return;
            }
            account.current = visit;
            const found = await prepare(visit.found, signal);
            if (mine !== turn.current) return;
            const guests = toGuests(visit.profiles);
            setGuests(guests);
            if (!isQuestion(guests)) setOthers([]);
            // The password has done its work.
            send({ type: 'start', form: null });
            setChosen(found);
        } catch (error) {
            if (mine !== turn.current) return;
            const problem = (error as AccountError).isTooOften === true ? { key: 'MOVE_WHO_PIN_WAIT', isAnswer: true } : readAnswer(error as AccountError, step);
            // Nobody typed anything wrong then, and the server says it in English only.
            const isReading = (error as AccountError).isReading === true && (error as AccountError).type === 'API';
            send({ type: 'refuse', problem: isReading ? { key: 'MOVE_NOT_READ', isAnswer: true } : problem });
        }
    };

    const goOnWith = (answer: Promise<SignIn>) => {
        const mine = leave();
        send({ type: 'go', step: 'browser' });
        answer
            .then((signIn) => {
                if (mine === turn.current) read((away) => visitAccount(signIn, withOthers, away));
            })
            .catch(() => {
                if (mine === turn.current) send({ type: 'refuse', problem: { key: 'SIGN_IN_BROWSER_FAILED', isAnswer: true } });
            });
    };
    const goOnWithFacebook = () => goOnWith(startFacebook().then(({ email, password }) => ({ type: 'Login', email, password, facebook: true })));
    const goOnWithApple = () => goOnWith(startApple().then(({ token, sub, email, name }) => ({ type: 'Apple', token, sub, email, name })));

    const submit = (isEmailValid: boolean) => {
        if (busy) return;
        if (auth !== null) {
            read(() => visitOwnAccount(auth.key, accountProfiles.map(toAccountProfile)));
            return;
        }
        const problem = findProblem(state, isEmailValid);
        if (problem !== null) send({ type: 'refuse', problem });
        else if (step === 'email') send({ type: 'go', step: 'password' });
        else read((away) => from === 'nuvio' ? visitNuvio(email, password, withOthers, away) : visitAccount({ type: 'Login', email, password }, withOthers, away));
    };

    const pressGuest = (guest: Guest) => {
        if (busy) return;
        send({ type: 'start', form: null });
        press(guest);
    };

    const typePin = async (pin: string) => {
        if (busy || account.current === null || asked === null) return;
        const mine = ++turn.current;
        send({ type: 'send' });
        try {
            await account.current.open(asked.id, pin);
            if (mine !== turn.current) return;
            open(asked, pin);
            send({ type: 'start', form: null });
        } catch (error) {
            if (mine !== turn.current) return;
            const { type, isTooOften } = error as AccountError;
            send({ type: 'refuse', problem: { key: isTooOften === true ? 'MOVE_WHO_PIN_WAIT' : type === 'API' ? 'PROFILES_WRONG_PIN' : 'SIGN_IN_NO_CONNECTION' } });
        }
    };

    const readOther = async (visit: Visit, guest: Guest, signal: AbortSignal): Promise<Coming> => {
        try {
            return { guest, chosen: await prepare(await visit.read(guest.id), signal) };
        } catch (_e) {
            throw guest;
        }
    };

    // Everybody who comes along is read before anything moves.
    const goOn = async () => {
        const visit = account.current;
        const { signal } = reader.current;
        if (busy || visit === null) return;
        if (!hasRoom) {
            send({ type: 'refuse', problem: { text: t('MOVE_WHO_FULL', { number: MAX_PEOPLE + 1 }) } });
            return;
        }
        const mine = ++turn.current;
        send({ type: 'send' });
        try {
            const others = await Promise.all(coming.map((guest) => readOther(visit, guest, signal)));
            if (mine !== turn.current) return;
            setOthers(others);
            send({ type: 'start', form: null });
        } catch (guest) {
            if (mine === turn.current) send({ type: 'refuse', problem: { text: t('MOVE_WHO_NOT_READ', { name: (guest as Guest).name }) } });
        }
    };

    // An account that could not be read still says who is signed in.
    const me = guests.concat(auth !== null ? toGuests(accountProfiles.map(toAccountProfile)) : []).find(({ isMine }) => isMine);
    const isMineClosed = me !== undefined && isClosed(me);

    // Until now the account said who the first person is. Somebody who only visits it may have said so themselves here, and
    // a face that they chose is not mixed with the one of the account.
    const toFirst = ({ avatar, gravatarHash, ...named }: Own): Own => {
        if (PERSON !== null) return {};
        const face = { avatar, gravatarHash };
        if (auth !== null) return { ...named, ...face };
        const hasFace = own.avatar !== undefined || own.gravatarHash !== undefined;
        return { ...named, ...(hasFace ? {} : face), ...own };
    };

    const move = async (chosen: Chosen) => {
        if (busy) return;
        const mine = leave();
        send({ type: 'send' });
        try {
            const named = me !== undefined ? await toOwn(me) : {};
            const coming = await Promise.all((others ?? []).map(toOther));
            // To make a PIN takes a moment, and until then they can still change their mind.
            if (mine !== turn.current) return;
            startMoving({ ...chosen, from: from ?? 'stremio', here: { addons, settings }, others: coming, own: toFirst(named) });
            // Whoever only looked at this page is asked again where they watch from.
            finishFirstStart();
        } catch (_e) {
            if (mine !== turn.current) return;
            startAnew();
            send({ type: 'refuse', problem: { key: 'MOVE_NO_ROOM' } });
        }
    };

    const back = () => {
        if (asked !== null) {
            // An answer about this PIN is for nobody any more.
            ++turn.current;
            send({ type: 'start', form: null });
            setAsked(null);
        } else if (others !== null && account.current !== null && isQuestion(guests)) setOthers(null);
        else if (chosen !== null || step !== 'email') startAnew();
        else if (from !== home) {
            startAnew();
            setFrom(home);
        } else navigate(-1);
    };

    return { auth, hasProfiles: accountProfiles.length > 1, withOthers, guests, isMineClosed, asked, others, from: result?.from ?? from, state, active, chosen, result, setFrom, send, submit, goOnWithFacebook, goOnWithApple, pressGuest, typePin, goOn, move, startAnew, back };
};

export default useMove;
