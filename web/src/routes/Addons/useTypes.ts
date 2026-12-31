// Copyright (C) 2026 The Noir Authors

import { useTranslation } from 'react-i18next';
import useTranslate from 'stremio/common/useTranslate';

// "Films, Series": what an add-on is about.
const useTypes = (types: string[] | undefined): string => {
    const { t } = useTranslation();
    const { typeName } = useTranslate();
    return Array.from(new Set((types ?? []).map(typeName))).join(t('LIST_COMMA'));
};

export default useTypes;
