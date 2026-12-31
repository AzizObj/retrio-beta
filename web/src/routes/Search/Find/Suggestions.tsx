// Copyright (C) 2026 The Noir Authors

import React, { useLayoutEffect, useRef, useState } from 'react';
import Button from 'stremio/components/Button';
import styles from './Find.less';

type Props = {
    words: string[],
    onChoose: (word: string) => void,
};

// One line of words. The ones that went to the lines under it are not shown, so the Tab key passes them.
const Suggestions = ({ words, onChoose }: Props) => {
    const ref = useRef<HTMLDivElement>(null);
    const [shown, setShown] = useState(0);

    useLayoutEffect(() => {
        const line = ref.current;
        if (line === null) return;
        const measure = () => {
            const buttons = Array.from(line.children) as HTMLElement[];
            setShown(buttons.filter(({ offsetTop }) => offsetTop === buttons[0].offsetTop).length);
        };
        const observer = new ResizeObserver(measure);
        measure();
        observer.observe(line);
        return () => observer.disconnect();
    }, [words]);

    return (
        <div ref={ref} className={styles['suggestions']}>
            {words.map((word, index) => (
                <Button key={word} className={styles['suggestion']} dir={'auto'} tabIndex={index < shown ? 0 : -1} data-gamepad-skip={index < shown ? undefined : ''} onClick={() => onChoose(word)}>{word}</Button>
            ))}
        </div>
    );
};

export default Suggestions;
