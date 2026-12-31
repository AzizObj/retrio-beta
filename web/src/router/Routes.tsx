// Copyright (C) 2017-2025 Smart code 203358507

import React from 'react';
import { flushSync } from 'react-dom';
import { Routes as RRoutes, Route as RRoute, useLocation, useNavigate, useNavigationType, matchPath } from 'react-router';
import type { Location } from 'react-router';
import { useProfile } from 'stremio/common';
import { isFirstStart } from 'stremio/common/FirstStart';
import { supportsViewTransitions } from 'stremio/common/Platform/device';
import routerPaths from './routerPaths';
import Route from './Route';

type RouterPath = typeof routerPaths[number];
type CachedView = {
    key: string,
    location: Location,
    route: RouterPath,
};

const VIEW_COUNT = Math.max(...routerPaths.map((route) => route.view)) + 1;

const getRouteForLocation = (location: Location) => {
    return routerPaths.find((route) => matchPath({ path: route.path, end: true }, location.pathname));
};

const getNextViews = (currentViews: (CachedView | null)[], location: Location) => {
    const route = getRouteForLocation(location);
    if (!route) {
        return currentViews;
    }

    return Array.from({ length: VIEW_COUNT }, (_, index) => {
        if (index < route.view) {
            return currentViews[index] || null;
        }

        if (index === route.view) {
            return {
                key: `${route.view}:${route.path}`,
                location,
                route,
            };
        }

        return null;
    });
};

const Routes = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const navigationType = useNavigationType();
    const profile = useProfile();
    const previousAuthRef = React.useRef(profile.auth);
    const [views, setViews] = React.useState<(CachedView | null)[]>(() => getNextViews([], location));

    /**
     * Replaced onRouteChange with following useEffect:
     */
    React.useEffect(() => {
        // Whoever signs out finds the way to bring their library, and can also just go back.
        if (previousAuthRef.current !== null && profile.auth === null) {
            previousAuthRef.current = profile.auth;
            navigate('/move', { replace: true });
        }

        // Handle redirect if user is logged in on intro screen
        if (profile.auth !== null && location.pathname === '/intro') {
            navigate('/', { replace: true });
        }

        previousAuthRef.current = profile.auth;
    }, [location.pathname, profile.auth]);

    // Somebody new sees the one question before the home page.
    React.useLayoutEffect(() => {
        // It is looked at on every page, so an account is known here before its owner signs out.
        if (isFirstStart(profile) && location.pathname === '/') navigate('/start', { replace: true });
    }, [location.pathname, profile.auth, profile.addons]);

    React.useLayoutEffect(() => {
        const updateViews = () => setViews((currentViews) => getNextViews(currentViews, location));

        if (
            navigationType === 'PUSH' &&
            supportsViewTransitions &&
            typeof document.startViewTransition === 'function' &&
            !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
            // The next page can come before this one has finished moving. That is no error.
            document.startViewTransition(() => flushSync(updateViews)).ready.catch(() => undefined);
        } else {
            updateViews();
        }
    }, [location, navigationType]);

    const visibleViews = views.filter((view): view is CachedView => view !== null);

    return (
        <div className={'routes-container'}>
            {
                visibleViews.map((view, index) => (
                    <RRoutes key={view.key} location={view.location}>
                        <RRoute
                            path={view.route.path}
                            element={
                                <Route
                                    component={view.route.element}
                                    focused={index === visibleViews.length - 1}
                                    pageBeneath={visibleViews[index - 1]?.location.pathname ?? null}
                                />
                            }
                        />
                    </RRoutes>
                ))
            }
        </div>
    );
};

export default Routes;
