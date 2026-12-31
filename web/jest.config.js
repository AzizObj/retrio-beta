// Copyright (C) 2026 The Noir Authors

const INSTEAD_OF = require('./instead-of');

module.exports = {
    moduleNameMapper: Object.fromEntries(Object.entries(INSTEAD_OF).map(([name, file]) => [`^${name.replace('.', '\\.')}$`, file])),
};
