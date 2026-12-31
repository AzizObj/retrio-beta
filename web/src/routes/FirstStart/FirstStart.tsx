// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useGoBack } from 'stremio-router';
import isPageCovered from 'stremio/common/closesFirst';
import { useStateAhead, withCoreSuspender } from 'stremio/common/CoreSuspender';
import { useCenteredPage } from 'stremio/common/CustomThemes';
import { finishFirstStart, isFirstStart } from 'stremio/common/FirstStart';
import useProfile from 'stremio/common/useProfile';
import { useProfiles } from 'stremio/common/useProfiles';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import BackKey from 'stremio/components/BackKey';
import Found from './Found';
import Guide from './Guide';
import Ways from './Ways';
import useCopiedLink from './useCopiedLink';
import styles from './FirstStart.less';

type LinkAddonProps = {
    onDone: () => void,
};

const LinkAddon = withCoreSuspender(({ onDone }: LinkAddonProps) => {
    // Otherwise all of this is built anew when the link comes, and forgets it.
    useStateAhead('addon_details');
    const { link, take, paste, fail, refuse } = useCopiedLink();

    return link === null ?
        <Guide take={take} paste={paste} onLater={onDone} />
        :
        <Found key={link} link={link} onFail={fail} onOther={refuse} onDone={onDone} />;
});

const FirstStart = () => {
    const { step } = useParams<{ step?: string }>();
    const navigate = useNavigate();
    const goBack = useGoBack();
    const active = useRouteActive();
    const profile = useProfile();
    // Whoever has answered can still come here with the way back. The guide is also for them, when a title has no sources.
    const [isNew] = useState(() => isFirstStart(profile));
    // The same guide, opened from a title without sources. It goes back there.
    const isFromTitle = step === 'service';
    const isLink = step === 'link' || isFromTitle;
    const { currentProfile } = useProfiles();
    const isAllowed = isNew && !isFromTitle || isLink && currentProfile?.canManageAddons !== false;
    useCenteredPage();

    const onDone = useCallback(() => {
        if (isFromTitle) return goBack();
        finishFirstStart();
        navigate('/', { replace: true });
    }, [navigate, goBack, isFromTitle]);

    useEffect(() => {
        if (!isAllowed) onDone();
    }, []);

    const onChoose = (to: string) => {
        if (to === '/') return onDone();
        navigate(to);
    };

    // Whoever leaves the question has looked at it, and that is an answer as well.
    const leaveRef = useRef(goBack);
    leaveRef.current = isLink ? goBack : onDone;
    useEffect(() => {
        if (!active) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || isPageCovered()) return;
            event.preventDefault();
            event.stopPropagation();
            leaveRef.current();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [active]);

    if (!isAllowed) return null;

    return (
        <div className={styles['page']}>
            {isLink ? <LinkAddon onDone={onDone} /> : <Ways onChoose={onChoose} />}
            {isLink && <BackKey onClick={goBack} />}
        </div>
    );
};

export default FirstStart;
