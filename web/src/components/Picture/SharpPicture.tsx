// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { getSharper } from 'stremio/common/sharperPicture';
import { isDecoded } from 'stremio/components/PeekCard/preparePeek';
import useSharper from './useSharper';
import styles from './SharpPicture.less';

type Props = {
    url: string,
    // For a picture that is seen only for a moment. It does not wait for its place to come to rest, and it begins with the
    // one with more points when the page before it has that one ready.
    atOnce?: boolean,
};

// The wide picture of a title, over the whole of its place. The one with more points comes over it when the place needs it.
const SharpPicture = ({ url, atOnce = false }: Props) => {
    const ref = useRef<HTMLImageElement>(null);
    const first = useMemo(() => {
        const sharper = atOnce ? getSharper(url) : null;
        return sharper !== null && isDecoded(sharper) ? sharper : url;
    }, [url, atOnce]);
    const [loaded, setLoaded] = useState<string | null>(null);
    const onLoad = useCallback(() => setLoaded(first), [first]);
    const sharper = useSharper(ref, first, loaded === first, atOnce);

    return (
        <React.Fragment>
            <img ref={ref} className={styles['picture']} src={first} alt={''} onLoad={onLoad} />
            {sharper !== null ? <img className={classNames(styles['picture'], styles['sharper'])} src={sharper} alt={''} /> : null}
        </React.Fragment>
    );
};

export default SharpPicture;
