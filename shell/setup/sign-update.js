#!/usr/bin/env node

// Describes a new version for the app, and signs what it says.
//
//   node setup/sign-update.js key <private key file>
//       Makes a new pair of keys once. The private half stays in that file, outside of the repository, and whoever
//       has it can update every copy of the app. The public half is printed, and is given to every build of the app
//       as NOIR_UPDATE_KEY. Make a second pair too, give both halves to the build with a comma between them, and put its
//       private half somewhere else: when the first one is lost, the second one still reaches every app.
//
//   node setup/sign-update.js sign <private key file> <setup.exe> <version> <address of the setup> [share] [Windows]
//       Prints the description of the version. It goes to every address in NOIR_UPDATE_ENDPOINT. The address of the setup
//       may be only its name, when it lies beside the description. The share is how many of a hundred computers get it: begin
//       with 5, and sign it again with 100 when nobody complains. Windows is the oldest build that it runs on.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REPOSITORY = path.resolve(__dirname, '..', '..');

function fail(message) {
    console.error(message);
    process.exit(1);
}

function makeKey(file) {
    const fromHere = path.relative(REPOSITORY, path.resolve(file));
    if (!fromHere.startsWith('..') && !path.isAbsolute(fromHere)) {
        fail('The private key must not be inside the repository.');
    }
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    // Never over a key that is already in use: the apps with its other half would refuse every update.
    fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 });
    const { x, y } = publicKey.export({ format: 'jwk' });
    return Buffer.concat([x, y].map((number) => Buffer.from(number, 'base64url'))).toString('hex');
}

function toNumber(text, name, from, to) {
    const number = Number(text);
    if (!Number.isInteger(number) || number < from || number > to) fail(`The ${name} is a number from ${from} to ${to}.`);
    return number;
}

function describe(keyFile, setup, version, url, share = '100', windows = '17763') {
    if (!/^\d+\.\d+\.\d+$/.test(version)) fail('The version is three numbers, like 1.2.0.');
    if (/^\w+:/.test(url) && !url.startsWith('https://')) fail('The address of the setup has to begin with https.');
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(setup)).digest('hex');
    const release = JSON.stringify({ version, url, sha256, share: toNumber(share, 'share', 0, 100), windows: toNumber(windows, 'build of Windows', 0, 999999) });
    const signature = crypto.sign('sha256', Buffer.from(release), {
        key: fs.readFileSync(keyFile, 'utf8'),
        dsaEncoding: 'ieee-p1363',
    }).toString('hex');
    return JSON.stringify({ release, signature }, null, 4);
}

const [command, ...values] = process.argv.slice(2);
if (command === 'key' && values.length === 1) {
    console.log(makeKey(...values));
} else if (command === 'sign' && values.length >= 4 && values.length <= 6) {
    console.log(describe(...values));
} else {
    fail(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 15).join('\n'));
}
