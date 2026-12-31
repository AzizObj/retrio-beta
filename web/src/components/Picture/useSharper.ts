// Copyright (C) 2026 The Noir Authors

import { useEffect, useState } from 'react';
import { getSharper } from 'stremio/common/sharperPicture';
import { decodePicture, isDecoded } from 'stremio/components/PeekCard/preparePeek';

// A title that is only passed on the way to another one asks for nothing, and a picture that grows is measured at its full size.
const REST = 600;
// So much larger than its own points can a picture be drawn before the eye sees it.
const STRETCH = 1.1;

// The address of the same picture with more points, once it is ready to paint. Null while the picture that is shown has enough of
// them, and when there is no other. It goes over the first one, which stays.
const useSharper = (ref: React.RefObject<HTMLImageElement>, url: string | null | undefined, isLoaded: boolean, atOnce = false): string | null => {
    const [ready, setReady] = useState<{ of: string, url: string } | null>(null);

    useEffect(() => {
        const sharper = getSharper(url);
        const image = ref.current;
        if (sharper === null || !isLoaded || image === null) return;
        let isOver = false;
        let timer: ReturnType<typeof setTimeout>;
        const measure = async () => {
            if (image.naturalWidth === 0) return;
            // The picture covers its place, so the longer side of that says how large it is drawn.
            const place = image.getBoundingClientRect();
            const drawn = Math.max(place.width / image.naturalWidth, place.height / image.naturalHeight);
            if (drawn * window.devicePixelRatio <= STRETCH) return;
            watcher.disconnect();
            await decodePicture(sharper);
            if (!isOver && isDecoded(sharper)) setReady({ of: url as string, url: sharper });
        };
        // It tells the first size too, and later ones: a larger window, another scale, a page that comes back.
        const watcher = new ResizeObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(measure, atOnce ? 0 : REST);
        });
        watcher.observe(image);
        return () => {
            isOver = true;
            watcher.disconnect();
            clearTimeout(timer);
        };
    }, [ref, url, isLoaded, atOnce]);

    return ready !== null && ready.of === url ? ready.url : null;
};

export default useSharper;
