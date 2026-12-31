declare const useDataExport: () => [
    DataExport & { exportLoading: boolean, exportFailed: boolean },
    () => void,
];

export = useDataExport;
