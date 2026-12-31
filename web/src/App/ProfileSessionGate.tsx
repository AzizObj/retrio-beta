// Copyright (C) 2017-2025 Smart code 203358507

import React from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useProfile, useProfiles, useProfileLock, withCoreSuspender } from 'stremio/common';
import { rememberFirst } from 'stremio/common/People';
import ServicesToaster from './ServicesToaster';
import ProfilePinGate from './ProfilePinGate';
import showsDownloads from './showsDownloads';

const isProfileGateBypassRoute = (pathname: string) => pathname === '/downloads';
const isPlayerRoute = (pathname: string) => pathname.startsWith('/player/');

const ProfileSessionGate = ({ children }: { children: React.ReactNode }) => {
    const location = useLocation();
    const navigate = useNavigate();
    const profile = useProfile();
    const { userProfiles, firstProfiles, accountProfiles, currentProfile } = useProfiles();
    const profileSwitchKeepsRouteRef = React.useRef(false);
    const sessionProfileIdRef = React.useRef<string | null>(profile.auth?.user?._id ?? null);
    const downloadsBypassRef = React.useRef(false);

    const profileLockApplies = userProfiles.length > 1 || currentProfile?.hasPin === true;
    const { locked, unlock } = useProfileLock(profileLockApplies, currentProfile?.hasPin === true);
    const profileSessionRequired = profileLockApplies && (locked || currentProfile?.locked === true);
    const downloadsOpen = showsDownloads(currentProfile, accountProfiles, navigator.onLine);
    downloadsBypassRef.current = isProfileGateBypassRoute(location.pathname) ?
        profileSessionRequired && downloadsOpen :
        downloadsBypassRef.current && isPlayerRoute(location.pathname);
    const profileSessionActive =
        profileSessionRequired &&
        !downloadsBypassRef.current;
    profileSwitchKeepsRouteRef.current = profileSessionActive;
    if (!profileSessionRequired) {
        sessionProfileIdRef.current = profile.auth?.user?._id ?? null;
    }

    // Whoever opens the app in another room still sees the first person there.
    const { profileLockTimeout: lockTimeout } = profile.settings;
    React.useEffect(() => {
        rememberFirst({ profiles: firstProfiles, byAccount: accountProfiles.length > 0, lockTimeout });
    }, [firstProfiles, accountProfiles, lockTimeout]);

    const onProfileSwitched = React.useCallback((nextUid?: string | null) => {
        const sameProfile = Boolean(nextUid) && nextUid === sessionProfileIdRef.current;
        const keepRoute = profileSwitchKeepsRouteRef.current && sameProfile;
        sessionProfileIdRef.current = nextUid ?? null;
        if (!keepRoute) {
            navigate('/', { replace: true });
        }
        unlock();
    }, [navigate, unlock]);

    const onRequestDownloads = React.useCallback(() => {
        navigate('/downloads');
    }, [navigate]);

    return (
        <>
            <ServicesToaster onProfileSwitched={onProfileSwitched} />
            <ProfilePinGate
                active={profileSessionActive}
                onRequestDownloads={downloadsOpen ? onRequestDownloads : undefined}
                onProfileSessionAuthed={unlock}
            >
                {children}
            </ProfilePinGate>
        </>
    );
};

export default withCoreSuspender(ProfileSessionGate);
