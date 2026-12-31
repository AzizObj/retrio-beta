// Copyright (C) 2026 The Noir Authors

// In pixels. A notch of a mouse wheel is more than this, and a touchpad sends many smaller parts.
const NOTCH = 30;

type Turn = Pick<WheelEvent, 'deltaX' | 'deltaY'> & Partial<Pick<WheelEvent, 'deltaMode'>>;

// Turns the wheel into steps of the volume: 1 is louder, -1 is quieter, 0 is nothing yet.
const createVolumeWheel = () => {
    let gathered = 0;

    return ({ deltaX, deltaY, deltaMode = 0 }: Turn): 1 | 0 | -1 => {
        // To the side, or with Shift held, it says nothing about the volume.
        if (Math.abs(deltaY) <= Math.abs(deltaX)) return 0;

        gathered = Math.sign(gathered) === Math.sign(deltaY) ? gathered + deltaY : deltaY;
        // Windows can be set to turn whole pages, and then a notch is one of those and not some pixels.
        if (deltaMode === 0 && Math.abs(gathered) < NOTCH) return 0;

        gathered = 0;
        return deltaY < 0 ? 1 : -1;
    };
};

export default createVolumeWheel;
