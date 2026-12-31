// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSettings } from 'stremio/common';

// The preview follows the thumb while it moves; the setting is saved once, when it is released.
const useSubtitlesPosition = () => {
    const [settings, updateSettings] = useSettings();
    const saved = settings.subtitlesOffset;
    const [value, setValue] = useState(saved);
    const valueRef = useRef(saved);

    const onSlide = useCallback((next: number) => {
        valueRef.current = next;
        setValue(next);
    }, []);

    const onComplete = useCallback(() => {
        if (valueRef.current !== saved) updateSettings({ subtitlesOffset: valueRef.current });
    }, [saved, updateSettings]);

    useEffect(() => onSlide(saved), [saved, onSlide]);

    return { value, onSlide, onComplete };
};

export default useSubtitlesPosition;
