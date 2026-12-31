// Copyright (C) 2026 The Noir Authors

import React, { forwardRef, memo, MouseEvent, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import PlayerButtonsPicker from 'stremio/components/PlayerButtonsPicker';
import { type Tool } from '../usePlayerTools';
import styles from './CustomizeMenu.less';

type Props = {
    className?: string,
    tools: Tool[],
    onCloseRequested: () => void,
};

// Every tool of the player in one place. The bar is right under it, so every change is seen at once.
const CustomizeMenu = memo(forwardRef<HTMLDivElement, Props>(({ className, tools, onCloseRequested }, ref) => {
    const { t } = useTranslation();

    const onMouseDown = useCallback((event: MouseEvent) => {
        // @ts-expect-error: Property 'customizeMenuClosePrevented' does not exist on type 'MouseEvent'.
        event.nativeEvent.customizeMenuClosePrevented = true;
    }, []);

    const getAction = (tool?: Tool) => {
        if (tool === undefined || tool.disabled) return null;
        return () => {
            if (!tool.repeats) onCloseRequested();
            tool.onClick();
        };
    };

    return (
        <div ref={ref} className={classNames(className, styles['customize-menu'])} onMouseDown={onMouseDown}>
            <h2>{t('FILM_ARRANGE')}</h2>
            <p className={styles['hint']} dir={'auto'}>{t('UI_PLAYER_TOOLS_HINT')}</p>
            <PlayerButtonsPicker getAction={(id) => getAction(tools.find(({ button }) => button === id))} />
        </div>
    );
}));

CustomizeMenu.displayName = 'CustomizeMenu';

export default CustomizeMenu;
