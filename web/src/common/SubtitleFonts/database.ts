// Copyright (C) 2026 The Noir Authors

const DATABASE_NAME = 'stremio-subtitle-fonts';
const STORE_NAME = 'fonts';

type SubtitleFont = {
    id: string,
    family: string,
    fullName: string,
    data: ArrayBuffer,
};

const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Database blocked'));
});

const run = async <T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) => {
    const database = await open();
    try {
        return await new Promise<T>((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, mode);
            const request = operation(transaction.objectStore(STORE_NAME));
            // Resolve on completion: a write can still fail (disk full) after its request succeeds.
            transaction.oncomplete = () => resolve(request.result);
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    } finally {
        database.close();
    }
};

const loadFonts = () => run<SubtitleFont[]>('readonly', (store) => store.getAll());
const saveFont = (font: SubtitleFont) => run('readwrite', (store) => store.put(font));
const deleteFont = (id: string) => run('readwrite', (store) => store.delete(id));

export { loadFonts, saveFont, deleteFont };
export type { SubtitleFont };
