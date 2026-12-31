// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LAYOUTS, OPTIONS, getOptionKeys, resetOptions, selectLayout, setOption, useCustomInterface, useInterfaceChange, type Option } from 'stremio/common/CustomInterface';
import { useCustomThemes } from 'stremio/common/CustomThemes';
import { Choice, Group, RowButton } from '../../components';
import LayoutPreview from './LayoutPreview';
import StyleCard from './StyleCard';
import styles from './LayoutPicker.less';

type OptionRowProps = {
    option: Option,
    value: string,
    onSelect: (option: Option, value: string) => void,
};

const OptionRow = ({ option, value, onSelect }: OptionRowProps) => {
    const { t } = useTranslation();
    const name = `UI_${option.toUpperCase()}`;
    const options = useMemo(() => OPTIONS[option].map((choice) => ({ value: choice, label: t(`${name}_${choice.toUpperCase()}`) })), [option, name, t]);
    const onChoice = useCallback((choice: string) => onSelect(option, choice), [option, onSelect]);

    return (
        <Choice rowId={`ui-${option}`} label={t(name)} options={options} value={value} onSelect={onChoice} />
    );
};

const LayoutPicker = () => {
    const { t } = useTranslation();
    const run = useInterfaceChange();
    const { layout, options } = useCustomInterface();
    const { look } = useCustomThemes();

    const onOption = useCallback((option: Option, value: string) => run(() => setOption(option, value)), [run]);
    const onReset = useCallback(() => run(resetOptions), [run]);

    return (
        <Group rowId={'layout'} title={t('UI_LAYOUT')}>
            <div className={styles['layouts']} role={'radiogroup'} aria-label={t('UI_LAYOUT')}>
                {LAYOUTS.map((id) => (
                    <StyleCard key={id} label={t(`UI_LAYOUT_${id.toUpperCase()}`)} selected={layout === id} onClick={() => run(() => selectLayout(id))}>
                        <LayoutPreview layout={id} />
                    </StyleCard>
                ))}
            </div>
            <div className={styles['dials']}>
                {getOptionKeys(look.scene !== 'plain').map((option) => <OptionRow key={option} option={option} value={options[option]} onSelect={onOption} />)}
            </div>
            <div className={styles['reset']}>
                <RowButton label={t('UI_RESET')} onClick={onReset} />
            </div>
        </Group>
    );
};

export default LayoutPicker;
