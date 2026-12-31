// Copyright (C) 2026 The Noir Authors

const SECOND = 1000;
// More than this between two times of the video is a jump, not playing.
const JUMP = 3 * SECOND;

// The times are those of the video, in milliseconds, so a paused video pauses the countdown too.
type Moment = {
    time: number,
    lastTime: number | null,
    outro: number | null,
    // What was seen of the credits before, in the milliseconds of the person.
    seen: number,
    speed: number,
};

// It begins with the credits. Somebody who jumps inside the credits gets all of the countdown again.
const getSeenCredits = ({ time, lastTime, outro, seen, speed }: Moment): number => {
    if (outro === null || time < outro) return 0;
    const jumped = lastTime === null || time < lastTime || time - lastTime > JUMP * Math.max(1, speed);
    return jumped ? 0 : seen + (time - Math.max(lastTime, outro)) / speed;
};

type Countdown = {
    time: number,
    duration: number | null,
    outro: number | null,
    seen: number,
    // How much of the credits is seen before the next episode starts.
    creditsSeconds: number,
    speed: number,
};

// In the seconds of the person, also when the video plays faster. Without credits the video plays to its very end.
const getSecondsLeft = ({ time, duration, outro, seen, creditsSeconds, speed }: Countdown): number | null => {
    const beforeCredits = outro === null ? Infinity : Math.max(0, outro - time) / speed;
    const left = Math.min(((duration ?? Infinity) - time) / speed, beforeCredits + creditsSeconds * SECOND - seen);
    return Number.isFinite(left) ? Math.max(0, Math.ceil(left / SECOND - 1e-6)) : null;
};

export { getSeenCredits, getSecondsLeft };
