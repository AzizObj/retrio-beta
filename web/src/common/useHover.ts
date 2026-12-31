// Copyright (C) 2026 The Noir Authors

import { useMemo, useState } from 'react';
import type { PointerEvent } from 'react';

// Whether a mouse or a pen is over an element. A finger leaves no hover behind. What React draws from inside the element
// elsewhere on the page, such as a bigger card over it, is not a part of it.
const useHover = () => {
    const [isHovered, setIsHovered] = useState(false);
    const hoverProps = useMemo(() => ({
        onPointerOver: ({ pointerType, currentTarget, target }: PointerEvent) => {
            setIsHovered(pointerType !== 'touch' && currentTarget.contains(target as Node));
        },
        onPointerLeave: () => setIsHovered(false),
    }), []);
    return { hoverProps, isHovered };
};

export default useHover;
