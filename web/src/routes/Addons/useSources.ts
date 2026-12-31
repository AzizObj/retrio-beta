// Copyright (C) 2026 The Noir Authors

import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import toPath from 'stremio/router/toPath';
import useTranslate from 'stremio/common/useTranslate';

// The ones that every account has, in the order that they stand in, with their short names.
const KNOWN = ['INSTALLED', 'OFFICIAL', 'COMMUNITY'];

type Choice = {
    // What is shown when the open list is none of these, like the type of an add-on that was just removed.
    title?: string,
    options: { value: string, label: string }[],
    value?: string,
    onSelect: (value: string) => void,
};

type Sources = {
    // Whose add-ons: mine, the official ones, those of the community, and what other add-ons bring.
    source: Choice,
    type: Choice,
    official: string | null,
};

const toRank = (name: string) => {
    const rank = KNOWN.indexOf(name.toUpperCase());
    return rank >= 0 ? rank : KNOWN.length;
};

const useSources = (installed: InstalledAddons, remote: RemoteAddons): Sources => {
    const { t } = useTranslation();
    const { typeName } = useTranslate();
    const navigate = useNavigate();

    return useMemo(() => {
        const onSelect = (value: string) => navigate(toPath(value));
        const catalogs = [...installed.selectable.catalogs, ...remote.selectable.catalogs].sort((a, b) => toRank(a.name) - toRank(b.name));
        const { types } = (installed.selected !== null ? installed : remote).selectable;
        const openType = installed.selected !== null ? installed.selected.request.type : remote.selected?.request.path.type ?? null;
        const openCatalog = catalogs.find(({ selected }) => selected);
        const selectedType = types.find(({ selected }) => selected);

        return {
            source: {
                options: catalogs.map(({ name, deepLinks }) => ({
                    value: deepLinks.addons,
                    label: toRank(name) < KNOWN.length ? t(`ADDONS_${name.toUpperCase()}`) : t(`ADDON_${name.toUpperCase()}`, { defaultValue: name }),
                })),
                value: openCatalog?.deepLinks.addons,
                title: openCatalog === undefined ? remote.selected?.request.path.id : undefined,
                onSelect,
            },
            type: {
                options: types.map(({ type, deepLinks }) => ({
                    value: deepLinks.addons,
                    label: type !== null ? typeName(type) : t('ADDONS_ALL_TYPES'),
                })),
                value: selectedType?.deepLinks.addons,
                title: selectedType === undefined ? openType !== null ? typeName(openType) : t('ADDONS_ALL_TYPES') : undefined,
                onSelect,
            },
            official: catalogs.find(({ name }) => name.toUpperCase() === 'OFFICIAL')?.deepLinks.addons ?? null,
        };
    }, [installed, remote, t, typeName, navigate]);
};

export default useSources;
