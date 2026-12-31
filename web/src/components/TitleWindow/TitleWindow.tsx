// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import PageArt from 'stremio/components/PageArt';
import Scene from 'stremio/components/Scene';
import useWindowEnd from './useWindowEnd';
import styles from './TitleWindow.less';

type Props = {
    className?: string,
    background?: string | null,
    poster?: string | null,
    children?: React.ReactNode,
};

// The side of a page that the chosen title fills: its picture over the full height, and the words at its foot. The colors of
// the picture go on over the rest of the page, so it ends in its own light and never at a line.
const TitleWindow = ({ className, background, poster, children }: Props) => {
    const { ref, end } = useWindowEnd<HTMLElement>();
    const place = { '--window-end': `${end}px` } as React.CSSProperties;

    return (
        <section ref={ref} className={classNames(className, styles['title-window'])}>
            <PageArt>
                <div className={styles['calm']} style={place} />
                {
                    background || poster ?
                        <>
                            <div className={styles['light']}>
                                <Scene className={styles['scene']} background={background} poster={poster} lightOnly={true} />
                            </div>
                            <div className={styles['art']} style={place}>
                                <Scene className={styles['scene']} shadeClassName={styles['shade']} background={background} poster={poster} side={'start'} />
                            </div>
                        </>
                        :
                        null
                }
            </PageArt>
            <div className={styles['words']}>{children}</div>
        </section>
    );
};

export default TitleWindow;
