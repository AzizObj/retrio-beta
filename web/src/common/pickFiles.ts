// Copyright (C) 2026 The Noir Authors

// Opens the file dialog of the system. Resolves with an empty list when it is cancelled.
const pickFiles = (accept: string, multiple = false) => new Promise<File[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.oncancel = () => resolve([]);
    input.click();
});

export default pickFiles;
