// Copyright (C) 2026 The Noir Authors

// Packages that a package of ours asks for, and that must not be in the app because of their licence. Every file beside this
// one has the name of such a package and stands in its place: in the build (webpack.config.js), in the tests (jest.config.js)
// and in the list of licences (setup/licenses.js of the shell).
const fs = require('fs');
const path = require('path');

module.exports = Object.fromEntries(fs.readdirSync(__dirname)
    .filter((file) => file !== 'index.js')
    .map((file) => [file, path.join(__dirname, file)]));
