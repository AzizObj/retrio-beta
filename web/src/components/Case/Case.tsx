// Copyright (C) 2026 The Noir Authors

import React, { useRef, useState } from 'react';
import classNames from 'classnames';
import { lettersOfLongestWord } from 'stremio/common/format';
import useSecondChance from 'stremio/common/useSecondChance';
import useSharper from 'stremio/components/Picture/useSharper';
import isWhole from './isWhole';
import styles from './Case.less';

type Props = {
    className?: string,
    // The best one first. The next one takes the place of one that cannot be had. Null while nobody knows yet which they are.
    sources: (string | null | undefined)[] | null,
    // Printed on a case whose poster cannot be had.
    name?: string | null,
};

// The case of a title: its poster, whole and with nothing on it. It fills the box that it is put in.
const Case = ({ className, sources, name }: Props) => {
    const [failed, setFailed] = useState<string[]>([]);
    // With the poster that was there before it, which stays under it: a better one can come a moment later.
    const [ready, setReady] = useState<{ source: string, whole: boolean, under: string | null } | null>(null);
    const source = sources?.find((url): url is string => typeof url === 'string' && url.length > 0 && !failed.includes(url));
    const isReady = source !== undefined && ready?.source === source;
    const before = isReady ? ready.under : ready?.source;
    const under = before !== source && sources?.includes(before) ? before : null;
    const ref = useRef<HTMLImageElement>(null);
    const sharper = useSharper(ref, source, isReady);
    useSecondChance(failed.length > 0, () => setFailed([]));

    const onLoad = async (image: HTMLImageElement, url: string) => {
        // Decoded before it is shown, so it never comes in strips.
        await image.decode().catch(() => undefined);
        // Another poster took its place meanwhile.
        if (!image.isConnected) return;
        const whole = isWhole(image.naturalWidth / image.naturalHeight, image.clientWidth / image.clientHeight);
        setReady((before) => ({ source: url, whole, under: whole || before === null || before.source === url ? null : before.source }));
    };

    return (
        <span className={classNames(className, styles['case'])}>
            {
                sources !== null && source === undefined && name ?
                    <span className={styles['printed']} dir={'auto'} style={{ '--letters': lettersOfLongestWord(name) } as React.CSSProperties}>{name}</span>
                    :
                    null
            }
            {
                [under, source].map((url) => url ?
                    <img
                        key={url}
                        ref={url === source ? ref : undefined}
                        className={classNames(styles['poster'], { [styles['ready']]: isReady || url === under, [styles['whole']]: ready?.source === url && ready.whole })}
                        src={url}
                        alt={''}
                        loading={'lazy'}
                        decoding={'async'}
                        draggable={false}
                        onLoad={({ currentTarget }) => onLoad(currentTarget, url)}
                        onError={() => setFailed((failed) => [...failed, url])}
                    />
                    :
                    null)
            }
            {sharper !== null ? <img className={classNames(styles['poster'], styles['sharper'], { [styles['whole']]: ready?.whole })} src={sharper} alt={''} draggable={false} /> : null}
        </span>
    );
};

export default Case;
