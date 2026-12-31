import { useEffect } from 'react';
import { type FileDropListener, useFileDrop } from './FileDrop';
import type { FileType } from './utils';

const useFileDropListener = (types: readonly FileType[], listener: FileDropListener) => {
    const { on, off } = useFileDrop();

    useEffect(() => {
        types.forEach((type) => on(type, listener));
        return () => types.forEach((type) => off(type, listener));
    }, [types, listener, on, off]);
};

export default useFileDropListener;
