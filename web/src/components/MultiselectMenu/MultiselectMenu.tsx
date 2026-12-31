// Copyright (C) 2017-2024 Smart code 203358507

import React from 'react';
import classNames from 'classnames';
import isPageCovered from 'stremio/common/closesFirst';
import useBinaryState from 'stremio/common/useBinaryState';
import useOutsideClick from 'stremio/common/useOutsideClick';
import { useRouteActive } from 'stremio/common/useRouteFocused';
import Popup from 'stremio/components/Popup';
import Dropdown from './Dropdown';
import Label from './Label';
import styles from './MultiselectMenu.less';

type Props = {
    className?: string,
    title?: string | (() => string | null),
    icon?: string,
    options: MultiselectMenuOption[],
    value?: any,
    disabled?: boolean,
    portal?: boolean,
    onSelect: (value: any) => void,
};

const MultiselectMenu = ({ className, title, icon, options, value, disabled, portal = false, onSelect }: Props) => {
    const [menuOpen, , closeMenu, toggleMenu] = useBinaryState(false);
    const [autoFocus, setAutoFocus] = React.useState(false);
    const multiselectMenuRef = useOutsideClick(closeMenu);
    const [level, setLevel] = React.useState<number>(0);
    const routeActive = useRouteActive();

    const selectedOption = options.find((opt) => opt.value === value);
    const labelText = typeof title === 'function' ? title() : title ?? selectedOption?.label;

    const onOptionSelect = React.useCallback((selectedValue: string | number) => {
        if (level) {
            setLevel(level + 1);
        } else {
            onSelect(selectedValue);
        }
        closeMenu();
    }, [level, onSelect, closeMenu]);

    // The one in a layer of its own does these two by itself.
    const isInPlace = menuOpen && !portal;
    React.useLayoutEffect(() => {
        const menu = multiselectMenuRef.current;
        if (!isInPlace || menu === null) return;
        const label = menu.querySelector<HTMLElement>('[aria-haspopup]');
        let last: EventTarget | null = null;
        const onFocusIn = ({ target }: FocusEvent) => {
            last = target;
        };
        menu.addEventListener('focusin', onFocusIn);
        return () => {
            menu.removeEventListener('focusin', onFocusIn);
            // The option that had the focus went away with the list.
            if (document.activeElement === document.body && last instanceof Node && !last.isConnected) label?.focus({ preventScroll: true });
        };
    }, [isInPlace, multiselectMenuRef]);
    React.useEffect(() => {
        if (!isInPlace || !routeActive) return;
        const onKeyDown = (event: KeyboardEvent) => {
            // What is open over the page closes first.
            if (event.code !== 'Escape' || isPageCovered(multiselectMenuRef.current)) return;
            event.preventDefault();
            event.stopPropagation();
            closeMenu();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [isInPlace, routeActive, closeMenu, multiselectMenuRef]);

    const onLabelClick = React.useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        setAutoFocus(event.detail === 0);
        toggleMenu();
    }, [toggleMenu]);

    React.useEffect(() => {
        if (portal && !routeActive) closeMenu();
    }, [portal, routeActive, closeMenu]);

    const containerClassName = classNames(styles['multiselect-menu'], { [styles['active']]: menuOpen }, className);
    const renderLabel = React.useCallback(({ ref, className: popupClassName }: { ref: React.Ref<HTMLDivElement>; className?: string }) => (
        <div ref={ref} className={classNames(containerClassName, popupClassName)}>
            <Label text={labelText} icon={icon} disabled={disabled} open={menuOpen} onClick={onLabelClick} />
        </div>
    ), [containerClassName, labelText, icon, disabled, menuOpen, onLabelClick]);
    const renderMenu = React.useCallback(() => menuOpen ? (
        <Dropdown
            level={level}
            setLevel={setLevel}
            options={options}
            onSelect={onOptionSelect}
            menuOpen={menuOpen}
            value={value}
        />
    ) : null, [menuOpen, level, options, onOptionSelect, value]);

    return portal ? (
        <Popup
            open={menuOpen}
            portal={true}
            autoFocus={autoFocus}
            menuClassName={styles['menu-popup']}
            onCloseRequest={closeMenu}
            renderLabel={renderLabel}
            renderMenu={renderMenu}
        />
    ) : (
        <div className={containerClassName} ref={multiselectMenuRef}>
            <Label text={labelText} icon={icon} disabled={disabled} open={menuOpen} onClick={onLabelClick} />
            {renderMenu()}
        </div>
    );
};

export default MultiselectMenu;
