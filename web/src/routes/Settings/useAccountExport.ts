// Copyright (C) 2017-2026 Smart code 203358507

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform, useToast } from 'stremio/common';
import useDataExport from './useDataExport';

const useAccountExport = () => {
    const { t } = useTranslation();
    const platform = usePlatform();
    const toast = useToast();
    const [dataExport, loadDataExport] = useDataExport();

    useEffect(() => {
        if (dataExport.exportUrl) {
            platform.openExternal(dataExport.exportUrl);
        }
    }, [dataExport.exportUrl]);

    useEffect(() => {
        if (dataExport.exportFailed) {
            toast.show({ type: 'error', title: t('DATA_EXPORT_FAILED'), message: t('DATA_EXPORT_FAILED_TEXT'), timeout: 6000 });
        }
    }, [dataExport.exportFailed]);

    return { loading: dataExport.exportLoading, start: loadDataExport };
};

export default useAccountExport;
