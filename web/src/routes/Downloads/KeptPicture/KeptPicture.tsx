// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useState } from 'react';
import Picture from 'stremio/components/Picture';

type Props = {
    className?: string,
    // Where the engine has the picture. It only gives it to the page itself, not to a tag in it.
    kept: string | null,
    // Where it is on the internet.
    source: string | null,
    // One that is better for this person, while there is internet.
    better?: string | null,
};

const pictures = new Map<string, Promise<string>>();

const read = (address: string) => {
    const known = pictures.get(address);
    if (known !== undefined) return known;
    const reading = fetch(address).then(async (response) => {
        if (!response.ok) throw new Error(`No picture: ${response.status}`);
        return URL.createObjectURL(await response.blob());
    });
    reading.catch(() => pictures.delete(address));
    pictures.set(address, reading);
    return reading;
};

const KeptPicture = ({ className, kept, source, better }: Props) => {
    const [picture, setPicture] = useState<string | null>(null);

    useEffect(() => {
        let isOver = false;
        setPicture(null);
        if (kept === null) {
            setPicture(source);
            return;
        }
        read(kept).catch(() => source).then((address) => {
            if (!isOver) setPicture(address);
        });
        return () => {
            isOver = true;
        };
    }, [kept, source]);

    return <Picture className={className} sources={[better, picture]} />;
};

export default KeptPicture;
