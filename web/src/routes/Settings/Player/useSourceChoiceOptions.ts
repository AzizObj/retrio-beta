// Copyright (C) 2026 The Noir Authors

import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from 'stremio/common';
import { inOnePiece } from 'stremio/common/format';
import { ORDERS, QUALITY_LIMITS, SIZE_LIMITS, setSourceChoice, useSourceChoice, type SourceChoice } from 'stremio/common/SourceChoice';

const NO_LIMIT = '';
const ORDER_LABELS: Record<SourceChoice['order'], string> = {
    quality: 'SOURCE_ORDER_QUALITY',
    ready: 'SOURCE_ORDER_READY',
    addons: 'SOURCE_ORDER_ADDONS',
};

const useSourceChoiceOptions = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const { order, quality, size } = useSourceChoice();

    const change = useCallback((next: Partial<SourceChoice>) => {
        try {
            setSourceChoice(next);
        } catch (error) {
            toast.show({ type: 'error', title: t('UI_SAVE_ERROR'), timeout: 4000 });
            console.error('SourceChoice', error);
        }
    }, [t, toast]);

    const orderSelect = useMemo(() => ({
        options: ORDERS.map((value) => ({ value, label: t(ORDER_LABELS[value]) })),
        value: order,
        onSelect: (value: SourceChoice['order']) => change({ order: value }),
    }), [order, change, t]);

    const qualitySelect = useMemo(() => ({
        options: [
            { value: NO_LIMIT, label: t('SOURCE_NO_LIMIT') },
            ...QUALITY_LIMITS.map((value) => ({ value, label: value })),
        ],
        value: quality ?? NO_LIMIT,
        onSelect: (value: string) => change({ quality: QUALITY_LIMITS.find((limit) => limit === value) ?? null }),
    }), [quality, change, t]);

    const sizeSelect = useMemo(() => ({
        options: [
            { value: NO_LIMIT, label: t('SOURCE_NO_LIMIT') },
            ...SIZE_LIMITS.map((value) => ({ value: String(value), label: inOnePiece(`${value} GB`) })),
        ],
        value: size !== null ? String(size) : NO_LIMIT,
        onSelect: (value: string) => change({ size: SIZE_LIMITS.find((limit) => String(limit) === value) ?? null }),
    }), [size, change, t]);

    // The add-ons have their own limits, and they already did all of it.
    return { orderSelect, qualitySelect, sizeSelect, hasLimits: order !== 'addons' };
};

export default useSourceChoiceOptions;
