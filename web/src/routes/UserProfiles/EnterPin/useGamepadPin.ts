// Copyright (C) 2026 The Noir Authors

import { useEffect, useRef, useState } from 'react';
import { useGamepad } from 'stremio/services';

const HANDLER_ID = 'enter-pin';

// Up and down turn the number, the first button takes it, and left takes the last one back. The number that is not taken yet, or
// null as long as nobody uses a gamepad.
const useGamepadPin = (pin: string, onChange: (pin: string) => void, onLeave: () => void) => {
    const gamepad = useGamepad();
    const [guess, setGuess] = useState<number | null>(null);
    const latest = useRef({ pin, guess, onChange, onLeave });
    latest.current = { pin, guess, onChange, onLeave };

    useEffect(() => {
        const onDirection = (direction?: string) => {
            const { pin, onChange } = latest.current;
            if (direction === 'up') setGuess((guess) => guess === null ? 0 : (guess + 1) % 10);
            if (direction === 'down') setGuess((guess) => guess === null ? 9 : (guess + 9) % 10);
            if (direction === 'left' && pin.length > 0) onChange(pin.slice(0, -1));
        };
        const onTake = () => {
            const { pin, guess, onChange } = latest.current;
            if (guess === null) return setGuess(0);
            setGuess(null);
            onChange(`${pin}${guess}`);
        };
        const onLeave = () => latest.current.onLeave();

        gamepad?.on('dpad', HANDLER_ID, onDirection);
        gamepad?.on('analog', HANDLER_ID, onDirection);
        gamepad?.on('buttonA', HANDLER_ID, onTake);
        gamepad?.on('buttonB', HANDLER_ID, onLeave);
        return () => {
            gamepad?.off('dpad', HANDLER_ID, onDirection);
            gamepad?.off('analog', HANDLER_ID, onDirection);
            gamepad?.off('buttonA', HANDLER_ID, onTake);
            gamepad?.off('buttonB', HANDLER_ID, onLeave);
        };
    }, [gamepad]);

    return guess;
};

export default useGamepadPin;
