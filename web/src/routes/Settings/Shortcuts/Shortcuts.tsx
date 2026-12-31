import React from 'react';
import { useTranslation } from 'react-i18next';
import { useShortcuts } from 'stremio/common';
import Combos from 'stremio/components/ShortcutsGroup/Combos';
import { Cell, Group } from '../components';

const Shortcuts = () => {
    const { t } = useTranslation();
    const { grouped } = useShortcuts();

    return (
        <React.Fragment>
            {
                grouped.map(({ name, label, shortcuts }) => (
                    <Group key={name} title={t(label)}>
                        {
                            shortcuts.map((shortcut) => (
                                <Cell key={shortcut.name} rowId={shortcut.name} label={t(shortcut.label)}>
                                    <Combos combos={shortcut.combos} />
                                </Cell>
                            ))
                        }
                    </Group>
                ))
            }
        </React.Fragment>
    );
};

export default Shortcuts;
