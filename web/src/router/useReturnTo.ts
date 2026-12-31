// Copyright (C) 2026 The Noir Authors

import { createContext, useCallback, useContext } from 'react';
import { useNavigate } from 'react-router';
import { normalizeRoutePathname } from './routePath';
import useGoBack from './useGoBack';

// The path of the page under this one.
const PageBeneathContext = createContext<string | null>(null);

// Opens another page in place of this one. Going back is enough when that page is still there under it.
const useReturnTo = () => {
    const pageBeneath = useContext(PageBeneathContext);
    const navigate = useNavigate();
    const goBack = useGoBack();

    return useCallback((path: string) => {
        if (pageBeneath !== null && normalizeRoutePathname(pageBeneath) === normalizeRoutePathname(path)) {
            goBack();
        } else {
            navigate(path, { replace: true });
        }
    }, [pageBeneath, navigate, goBack]);
};

export const PageBeneathProvider = PageBeneathContext.Provider;

export default useReturnTo;
