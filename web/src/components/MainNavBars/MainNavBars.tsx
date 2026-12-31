// Copyright (C) 2017-2023 Smart code 203358507

import React, { memo, useRef } from 'react';
import classnames from 'classnames';
import { useGoBack } from 'stremio-router';
import { useContentGamepadNavigation, useHorizontalNavGamepadNavigation } from 'stremio/services/GamepadNavigation';
import FrameRail from 'stremio/components/NavBar/FrameRail';
import { HorizontalNavBar } from 'stremio/components/NavBar';
import FullscreenKey from 'stremio/components/NavBar/FullscreenKey';
import styles from './MainNavBars.less';

type Props = {
    className: string,
    route?: string,
    query?: string,
    children?: React.ReactNode,
    backButton?: boolean,
    // A page that has its own search field needs no other over it.
    ownSearch?: boolean,
    // The page goes on behind the navigation, and keeps "--rail-room" free at its start itself.
    wide?: boolean,
};

const MainNavBars = memo(({ className, route, query, children, backButton = false, ownSearch = false, wide = false }: Props) => {
    const contentRef = useRef(null);
    const goBack = useGoBack();
    const navRoute = route === 'continue_watching' ? 'library' : (route ?? '');
    useContentGamepadNavigation(contentRef, navRoute);
    useHorizontalNavGamepadNavigation(navRoute, backButton ? goBack : undefined);

    return (
        <div className={classnames(className, styles['main-nav-bars-container'])}>
            <FrameRail className={styles['vertical-nav-bar']} route={route} />
            <div className={classnames(styles['page'], { [styles['wide']]: wide })}>
                {((route === 'search' && !ownSearch) || backButton) && (
                    <HorizontalNavBar
                        className={styles['page-head']}
                        route={route}
                        query={query}
                        backButton={backButton}
                        searchBar={route === 'search'}
                        pageHead={true}
                    />
                )}
                <div ref={contentRef} className={styles['nav-content-container']}>{children}</div>
            </div>
            <FullscreenKey />
        </div>
    );
});

export default MainNavBars;
