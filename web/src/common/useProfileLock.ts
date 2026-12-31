// Copyright (C) 2017-2025 Smart code 203358507

import { useCallback, useEffect, useRef, useState } from 'react';
import { useCore } from 'stremio/core';
import { PERSON, endArrival, getArrival, openRoom, usePeople } from './People';
import useProfile from './useProfile';
import useSettings from './useSettings';

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focusin', 'click'];
const PLAYING_EVENTS = ['PlayerPlaying', 'TraktPlaying'];
// A clock is put right by a few seconds now and then.
const CLOCK_DRIFT = 60 * 1000;
// A longer timer goes off at once.
const LONGEST_TIMER = 2 ** 31 - 1;
const PAUSED_EVENTS = ['TraktPaused', 'PlayerEnded', 'PlayerStopped'];

const isUnlockedOnStartup = (lockTimeout: number | null, lastActivity: string | null) => {
    if (lockTimeout === null) return true;
    if (!lockTimeout || !lastActivity) return false;
    const away = Date.now() - Date.parse(lastActivity);
    // A clock that was set back does not open what is locked.
    return away > -CLOCK_DRIFT && away < lockTimeout;
};

// Whoever comes from another room showed who they are there, or still has to do it here.
const isLockedOnStartup = (closed: boolean, lockTimeout: number | null, lastActivity: string | null) => {
    return closed || getArrival() === null && !isUnlockedOnStartup(lockTimeout, lastActivity);
};

const useProfileLock = (enabled: boolean, hasPin: boolean) => {
    const core = useCore();
    const profile = useProfile();
    const [settings, updateSettings] = useSettings();
    const { first, closed } = usePeople();
    const lockTimeout = PERSON === null ? settings.profileLockTimeout : first.lockTimeout;
    // Whoever adds the second person sits in front of the screen, so nothing locks behind them.
    const [locked, setLocked] = useState(() => enabled && isLockedOnStartup(closed, lockTimeout, settings.profileLockLastActivity));
    const authKeyRef = useRef(profile?.auth?.key);
    const lastActivityRef = useRef(Date.parse(settings.profileLockLastActivity ?? '') || Date.now());
    const hasPinRef = useRef(hasPin);
    hasPinRef.current = hasPin;
    const settingsRef = useRef(settings);
    const updateSettingsRef = useRef(updateSettings);
    settingsRef.current = settings;
    updateSettingsRef.current = updateSettings;

    const timeout = enabled && !locked ? lockTimeout : 0;

    const persist = useCallback((lastActivity: number | null) => {
        const profileLockLastActivity = lastActivity === null ? null : new Date(lastActivity).toISOString();
        if (settingsRef.current.profileLockLastActivity === profileLockLastActivity) return;
        updateSettingsRef.current({
            ...settingsRef.current,
            profileLockLastActivity
        });
    }, []);

    const lock = useCallback(() => {
        endArrival();
        persist(null);
        setLocked(true);
    }, [persist]);

    const unlock = useCallback(() => {
        lastActivityRef.current = Date.now();
        persist(lastActivityRef.current);
        openRoom();
        setLocked(false);
    }, [persist]);

    useEffect(() => {
        const arrival = getArrival();
        if (!closed && arrival !== null && 'opened' in arrival) unlock();
    }, [closed, unlock]);

    // Whoever signs in is the person in front of the screen. Nobody gets around a PIN by signing somebody out.
    useEffect(() => {
        const prevKey = authKeyRef.current;
        const newKey = profile?.auth?.key;
        authKeyRef.current = newKey;

        if (prevKey === newKey) return;
        if (newKey === undefined && hasPinRef.current) lock();
        else unlock();
    }, [profile?.auth, lock, unlock]);

    useEffect(() => {
        if (!timeout) return;

        let hiddenAt = document.hidden ? Date.now() : Infinity;
        let playing = false;
        let timer = 0;

        const persistActivity = () => persist(lastActivityRef.current);
        const tick = () => {
            if (playing) return;
            const away = Date.now() - lastActivityRef.current;
            const remaining = timeout - Math.max(0, away);
            // A clock that was set back does not keep it open either.
            if (remaining <= 0 || away < -CLOCK_DRIFT) {
                lock();
            } else {
                timer = window.setTimeout(tick, Math.min(remaining, LONGEST_TIMER));
            }
        };
        const onActivity = () => {
            lastActivityRef.current = Date.now();
        };
        const onPlayerEvent = (name: string) => {
            if (PLAYING_EVENTS.includes(name)) {
                playing = true;
                onActivity();
            } else if (PAUSED_EVENTS.includes(name) && playing) {
                playing = false;
                onActivity();
                window.clearTimeout(timer);
                tick();
            }
        };
        const onVisibilityChange = () => {
            if (document.hidden) {
                hiddenAt = Date.now();
                persistActivity();
                return;
            }
            lastActivityRef.current = Math.min(lastActivityRef.current, hiddenAt);
            window.clearTimeout(timer);
            tick();
        };

        ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, onActivity, { capture: true, passive: true }));
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('pagehide', persistActivity);
        core.on('event', onPlayerEvent);
        tick();

        return () => {
            window.clearTimeout(timer);
            ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, onActivity, { capture: true }));
            document.removeEventListener('visibilitychange', onVisibilityChange);
            window.removeEventListener('pagehide', persistActivity);
            core.off('event', onPlayerEvent);
        };
    }, [core, timeout, lock, persist]);

    return { locked, unlock };
};

export default useProfileLock;
