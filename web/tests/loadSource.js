// Copyright (C) 2026 The Noir Authors

const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..');
const loaded = new Map();

// The files of the app call each other by "./name" or "stremio/name", and leave out the end of the name.
const findSource = (name, folder) => {
    const file = name.startsWith('stremio/') ? path.join(ROOT, 'src', name.slice('stremio/'.length)) : path.resolve(folder, name);
    return [file, `${file}.ts`, `${file}.tsx`, path.join(file, 'index.ts'), `${file}.js`].find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
};

// Jest reads only JavaScript here, so the file of the app is translated first. ES5 is what the build makes of it,
// and some code means something else there: a spread of a Set is empty.
const loadFile = (file, modules, mocks) => {
    // The looks do not matter to a test.
    if (file.endsWith('.less')) return { default: {} };
    if (file.endsWith('.json')) return require(file);
    if (!modules.has(file)) {
        const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES5, jsx: ts.JsxEmit.React, esModuleInterop: true } });
        const module = { exports: {} };
        const load = (name) => {
            if (Object.hasOwn(mocks, name)) return mocks[name];
            return /^\.|^stremio\//.test(name) ? loadFile(findSource(name, path.dirname(file)), modules, mocks) : require(name);
        };
        modules.set(file, module);
        new Function('module', 'exports', 'require', outputText)(module, module.exports, load);
    }
    return modules.get(file).exports;
};

const loadSource = (file, mocks) => loadFile(path.join(ROOT, file), mocks ? new Map() : loaded, mocks ?? {});

module.exports = loadSource;
