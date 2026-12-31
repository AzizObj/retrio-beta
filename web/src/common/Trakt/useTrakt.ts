// Copyright (C) 2026 The Noir Authors

import { useCallback } from 'react';
import useProfile from '../useProfile';
import useAccount from '../Account/useAccount';
import type { Question } from '../Account';
import { PERSON } from '../People/room';
import { askTrakt } from './engine';

// Whose Trakt it is: a person of this device, a profile of an account, or the first one here.
export const useTraktPerson = (): string => {
    const account = useProfile().auth?.user._id;
    return PERSON ?? account ?? 'main';
};

const useTrakt = () => {
    const person = useTraktPerson();
    return useAccount(useCallback((what: Question) => askTrakt(person, what), [person]));
};

export default useTrakt;
