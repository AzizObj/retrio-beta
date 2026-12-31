// Copyright (C) 2026 The Noir Authors

import type { ForwardRefExoticComponent, HTMLAttributes, RefAttributes } from 'react';

type Props = Omit<HTMLAttributes<HTMLDivElement>, 'autoFocus'> & {
    autoFocus?: boolean,
    disabled?: boolean,
};

declare const Modal: ForwardRefExoticComponent<Props & RefAttributes<HTMLDivElement>>;
export default Modal;
