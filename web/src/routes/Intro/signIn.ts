// Copyright (C) 2026 The Noir Authors

// One question at a time: the pages of signing in, what each one needs, and where it leads.

export type Step = 'email' | 'password' | 'create' | 'new-password' | 'terms' | 'guest' | 'forgot' | 'reset' | 'browser';

export type Problem = {
    // Our own words, or the words of the server when we have none.
    key?: string,
    text?: string,
    // The server said no. The other problems are found here, before anything is sent.
    isAnswer?: boolean,
};

export type Agreement = 'terms' | 'privacy' | 'marketing';

export type State = {
    step: Step,
    email: string,
    password: string,
    again: string,
    terms: boolean,
    privacy: boolean,
    marketing: boolean,
    problem: Problem | null,
    busy: boolean,
};

export type Action =
    { type: 'go', step: Step } |
    { type: 'write', field: 'email' | 'password' | 'again', value: string } |
    { type: 'agree', to: Agreement } |
    { type: 'send' } |
    { type: 'refuse', problem: Problem } |
    { type: 'start', form: string | null };

type ServerError = { type?: string, code?: number, message?: string };

const FETCH_FAILED = 1;

export const NEXT: Partial<Record<Step, Step>> = { 'email': 'password', 'create': 'new-password', 'new-password': 'terms' };

export const PREVIOUS: Partial<Record<Step, Step>> = {
    'password': 'email',
    'create': 'email',
    'new-password': 'create',
    'terms': 'new-password',
    'guest': 'email',
    'forgot': 'password',
};

export const getStart = (form: string | null): State => ({
    step: form === 'signup' ? 'create' : 'email',
    email: '',
    password: '',
    again: '',
    terms: false,
    privacy: false,
    marketing: false,
    problem: null,
    busy: false,
});

export const reduce = (state: State, action: Action): State => {
    switch (action.type) {
        case 'start':
            return getStart(action.form);
        case 'go': {
            // A password belongs to the email it was typed for, and so does what its person agreed to.
            const isNew = action.step === 'email' || action.step === 'create' || action.step === 'forgot';
            return { ...state, ...(isNew ? { password: '', again: '', terms: false, privacy: false, marketing: false } : {}), step: action.step, problem: null, busy: false };
        }
        case 'write':
            return { ...state, [action.field]: action.value, problem: null };
        case 'agree':
            return { ...state, [action.to]: !state[action.to], problem: null };
        case 'send':
            return { ...state, problem: null, busy: true };
        case 'refuse':
            // The person left the question that this answers.
            if (action.problem.isAnswer && !state.busy && state.step !== 'browser') return state;
            // What the browser was opened for did not happen, so it starts again.
            return { ...state, step: state.step === 'browser' ? 'email' : state.step, problem: action.problem, busy: false };
    }
};

// What is missing on this page before it can lead on.
export const findProblem = ({ step, email, password, again, terms, privacy }: State, isEmailValid: boolean): Problem | null => {
    const asksEmail = step === 'email' || step === 'create' || step === 'forgot';
    if (asksEmail && (email.length === 0 || !isEmailValid)) return { key: 'INVALID_EMAIL' };
    if ((step === 'password' || step === 'new-password') && password.length === 0) return { key: 'INVALID_PASSWORD' };
    if (step === 'new-password' && password !== again) return { key: 'PASSWORDS_NOMATCH' };
    if ((step === 'terms' || step === 'guest') && !terms) return { key: 'MUST_ACCEPT_TERMS' };
    if (step === 'terms' && !privacy) return { key: 'MUST_ACCEPT_PRIVACY_POLICY' };
    return null;
};

// The words for a no of the server. It answers in English, so the usual ones are said in the language of the app.
export const readAnswer = (error: ServerError, step: Step): Problem => {
    const text = error.message ?? '';
    if (error.type === 'Env' && error.code === FETCH_FAILED) return { key: 'SIGN_IN_NO_CONNECTION', isAnswer: true };
    if (step === 'password' && /passphrase|password|not found/i.test(text)) return { key: 'SIGN_IN_WRONG_PASSWORD', isAnswer: true };
    if (step === 'terms' && /already|exists|in use|taken/i.test(text)) return { key: 'SIGN_IN_EMAIL_TAKEN', isAnswer: true };
    return text.length > 0 ? { text, isAnswer: true } : { key: 'SIGN_IN_FAILED', isAnswer: true };
};
