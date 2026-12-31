// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { withoutAddresses } from 'stremio/common/format';
import styles from './Description.less';

type Props = {
    className?: string,
    text: string | null | undefined,
};

const isClamped = (element: HTMLElement) => element.scrollHeight > element.clientHeight + 1;

const Description = ({ className, text: given }: Props) => {
    const text = withoutAddresses(given);
    const [expanded, setExpanded] = useState(false);
    const [clamped, setClamped] = useState(false);

    const ref = useRef<HTMLParagraphElement>(null);
    const isThere = typeof text === 'string' && text.length > 0;

    // Open, it is as tall as its text, so only the closed one says whether there is more.
    useLayoutEffect(() => {
        const element = ref.current;
        if (!isThere || expanded || element === null) return;
        const observer = new ResizeObserver(() => setClamped(isClamped(element)));
        observer.observe(element);
        setClamped(isClamped(element));
        return () => observer.disconnect();
    }, [isThere, expanded, text]);

    const opens = expanded || clamped;
    const toggle = useCallback(() => setExpanded((expanded) => !expanded), []);
    const onKeyDown = useCallback((event: React.KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        toggle();
    }, [toggle]);

    useEffect(() => {
        setExpanded(false);
    }, [text]);

    if (!isThere) return null;

    return (
        <p
            ref={ref}
            className={classNames(className, styles['description'], { [styles['expandable']]: opens, [styles['expanded']]: expanded })}
            dir={'auto'}
            {...(opens ? { 'role': 'button', 'tabIndex': 0, 'aria-expanded': expanded, 'onClick': toggle, onKeyDown } : {})}
        >
            {text}
        </p>
    );
};

export default Description;
