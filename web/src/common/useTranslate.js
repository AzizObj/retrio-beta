// Copyright (C) 2017-2023 Smart code 203358507

const { useCallback } = require('react');
const { useTranslation } = require('react-i18next');

const words = (text) => text.toLowerCase().split(/\s+/);

const useTranslate = () => {
    const { t, i18n } = useTranslation();

    const string = useCallback((key) => t(key), [t]);

    const stringWithPrefix = useCallback((value, prefix, fallback = null) => {
        const key = `${prefix}${value}`;
        const defaultValue = fallback ?? value.charAt(0).toUpperCase() + value.slice(1);

        return t(key, {
            defaultValue,
        });
    }, [t]);

    // The name of a choice that holds many titles of a type: "Films", not "Film".
    const typeName = useCallback((type) => t(`TYPE_${type}_PL`, { defaultValue: stringWithPrefix(type, 'TYPE_') }), [t, stringWithPrefix]);

    // Most addons name their lists with the same few English words.
    const translateName = useCallback((name) => {
        return stringWithPrefix(name.trim().toLowerCase().replace(/\W+/g, '_'), 'CATALOG_NAME_', name);
    }, [stringWithPrefix]);

    const catalogTitle = useCallback(({ addon, id, name, type, title } = {}, withType = true) => {
        if (title) return title;

        if (addon && id && name) {
            const partialKey = `${addon.manifest.id.split('.').join('_')}_${id}`;
            const translatedName = stringWithPrefix(partialKey, 'CATALOG_', translateName(name));

            // "Free films" says already what it holds.
            if (type && withType && !words(translatedName).includes(typeName(type).toLowerCase())) {
                return `${translatedName} - ${typeName(type)}`;
            }

            return translatedName;
        }

        return null;
    }, [stringWithPrefix, translateName, typeName]);

    // "Films, Series, and Others", the way that the language writes a list.
    const typesTitle = useCallback((types) => {
        return new Intl.ListFormat(i18n.language).format(types.map(typeName));
    }, [typeName, i18n.language]);

    return {
        string,
        stringWithPrefix,
        typeName,
        catalogTitle,
        typesTitle,
    };
};

module.exports = useTranslate;
