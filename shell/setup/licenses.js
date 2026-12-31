#!/usr/bin/env node

// Writes one page with the licence of everything that is inside the app.
//
//   node setup/licenses.js <folder of the web UI> <page.html> [--release | --rehearsal]
//
// It stops at a licence that is not in the list below, so that somebody reads it first. With --release it also stops
// at every part that must not be given to other people. Without it, those parts are only named. A --rehearsal has what the
// app for other people has.

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SHELL = path.resolve(__dirname, '..');
const TARGET = 'x86_64-pc-windows-msvc';
// build-engine.sh makes our streaming server from what lies here, and make-app.sh takes it along if it is there.
const HOME = path.resolve(SHELL, '..');
const goSays = (name) => execFileSync('go', ['env', name], { encoding: 'utf8' }).trim();
const ENGINE = path.join(SHELL, 'target', 'release', 'noir-engine.exe');

const KNOWN = new Set([
    '0BSD', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'BSL-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'FTL', 'GPL-2.0',
    'GPL-2.0-or-later', 'GPL-3.0-only', 'GPL-3.0-or-later', 'ISC', 'LGPL-2.1', 'LGPL-2.1-or-later', 'MIT', 'MIT-Modern-Variant', 'MPL-2.0',
    'NTP', 'OFL-1.1', 'public domain', 'Unicode-DFS-2016', 'Unlicense', 'X11', 'Zlib',
]);

// These cannot be joined with the GPL-2.0 of the web UI in one program.
const AGAINST_GPL_2 = new Set(['Apache-2.0', 'GPL-3.0-only']);

// Packages that do not say their licence in the usual place. It was read in their files or on their pages.
const CORRECTED = {
    'stretch': { license: 'MIT', owner: '2018 Visly Inc.' },
    'thirty-two': { license: 'MIT' },
};

const LICENSE_FILE = /^(un)?licen[sc]e|^copying|^copyright|^notice/i;
const CODE = /\.(rs|js|ts|json|toml)$/i;

// Where people find the source of this app. Empty until there is such a place.
const ourSource = (web) => read(path.join(web, 'src', 'common', 'Legal', 'index.ts')).match(/^export const SOURCE = '(.*)';/m)[1];
const read = (file) => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
const readJson = (file) => JSON.parse(read(file));
const standard = (name) => read(path.join(__dirname, 'licenses', `${name}.txt`));
const namesIn = (license) => license.split(/\s+(?:AND|OR)\s+|[/()]/).map((name) => name.trim()).filter(Boolean);

function fail(message) {
    console.error(message);
    process.exit(1);
}

function textsIn(folder, license) {
    const names = fs.readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name) && !CODE.test(entry.name))
        .map(({ name }) => name)
        .sort();
    // Where a package gives the choice, this app takes the MIT licence.
    const mit = names.filter((name) => /mit/i.test(name));
    const chosen = mit.length > 0 && !/\bAND\b/.test(license) ? mit : names;
    return chosen.map((name) => read(path.join(folder, name)));
}

function standardTexts(name, license, owner) {
    if (namesIn(license).includes('MIT')) return [standard('MIT').replace('{owner}', owner || `the authors of ${name}`)];
    if (license === 'GPL-3.0-only') return [standard('GPL-3.0')];
    return fail(`${name} has no text for its licence (${license})`);
}

function toPackage({ name, version, license, owner, source, folders }) {
    const said = { license, owner, ...CORRECTED[name] };
    if (!said.license) fail(`${name} ${version} does not say its licence`);
    const texts = folders.map((folder) => textsIn(folder, said.license)).find(({ length }) => length > 0);
    return { name, version, license: said.license, source, texts: texts ?? standardTexts(name, said.license, said.owner) };
}

// Every package that the web UI needs to run, and what those need.
function webPackages(web) {
    const found = new Map();
    // Our own code stands in the place of these, so they are not inside.
    const replaced = path.join(web, 'instead-of');
    const left = fs.existsSync(replaced) ? new Set(fs.readdirSync(replaced)) : new Set();
    const locate = (from, name) => {
        for (let folder = from; ; folder = path.dirname(folder)) {
            const candidate = path.join(folder, 'node_modules', name);
            if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate);
            if (folder === path.dirname(folder)) return fail(`${name} is not installed`);
        }
    };
    const visit = (folder) => {
        if (found.has(folder)) return;
        const { name, version, license, author, repository, dependencies } = readJson(path.join(folder, 'package.json'));
        found.set(folder, toPackage({
            name, version, license, folders: [folder],
            owner: author?.name ?? author?.replace(/\s*[<(].*/, ''),
            source: (repository?.url ?? repository)?.replace(/^git\+/, '').replace(/\.git$/, ''),
        }));
        Object.keys(dependencies ?? {}).filter((dependency) => !left.has(dependency)).forEach((dependency) => visit(locate(folder, dependency)));
    };
    Object.keys(readJson(path.join(web, 'package.json')).dependencies).forEach((name) => visit(locate(web, name)));
    return [...found.values()].map((part) => ({
        ...part,
        blocked: AGAINST_GPL_2.has(part.license) && `${part.license} cannot be joined with the GPL-2.0 of the web UI`,
    }));
}

const cargo = () => JSON.parse(execFileSync(
    'cargo',
    ['metadata', '--format-version', '1', '--offline', '--locked', '--filter-platform', TARGET],
    { cwd: SHELL, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }
));

// Every crate whose code ends up in the program. Those that only help while it is built are left out.
function crates({ packages, resolve }) {
    const byId = new Map(packages.map((item) => [item.id, item]));
    const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
    const isMacro = ({ targets }) => targets.some(({ kind }) => kind.includes('proc-macro'));
    const found = new Set();
    const visit = (id) => {
        if (found.has(id) || isMacro(byId.get(id))) return;
        found.add(id);
        nodes.get(id).deps
            .filter(({ dep_kinds }) => dep_kinds.some(({ kind }) => kind === null))
            .forEach(({ pkg }) => visit(pkg));
    };
    visit(resolve.root);
    found.delete(resolve.root);
    return [...found].map((id) => {
        const { name, version, license, authors, repository, source, manifest_path } = byId.get(id);
        const folder = path.dirname(manifest_path);
        return toPackage({
            name, version, license,
            // A crate that comes straight from a repository can have the text beside its folder.
            folders: source.startsWith('git+') ? [folder, path.dirname(folder)] : [folder],
            owner: authors.map((author) => author.replace(/\s*<.*/, '')).join(', '),
            source: repository,
        });
    });
}

// A Go module only has the text of its licence, not the name.
const GO_LICENSES = [
    ['Apache-2.0', /Apache License\s+Version 2\.0/],
    ['MPL-2.0', /Mozilla Public License,? Version 2\.0/i],
    ['MIT', /Permission is hereby granted, free of charge/],
    ['ISC', /Permission to use, copy, modify, and(?:\/or)? distribute/],
    ['BSD-3-Clause', /Redistribution and use in source[^]*(?:Neither the name|may not be used to endorse)/i],
    ['BSD-2-Clause', /Redistribution and use in source(?![^]*(?:Neither the name|may not be used to endorse))/i],
];

function goPackage({ folder, ...part }) {
    if (!fs.existsSync(folder)) fail(`${part.name} is not in ${folder}`);
    const texts = textsIn(folder, '');
    const names = GO_LICENSES.filter(([, words]) => words.test(texts.join('\n'))).map(([name]) => name);
    if (names.length === 0) fail(`Read the licence in ${folder}`);
    return { ...part, license: names.join(' AND '), texts };
}

// Our streaming server and every module inside it, as the program itself lists them.
function engine(address) {
    if (!fs.existsSync(ENGINE)) return [];
    const go = goSays('GOROOT');
    const home = path.join(HOME, 'engine');
    const list = execFileSync(path.join(go, 'bin', 'go.exe'), ['version', '-m', ENGINE], { encoding: 'utf8' });
    const lines = list.split('\n').map((line) => line.trim().split('\t'));
    const modules = lines.flatMap(([kind, name, version], index) => {
        if (kind !== 'dep') return [];
        const source = `https://pkg.go.dev/${name}@${version}`;
        const [next, ours] = lines[index + 1];
        if (next === '=>') {
            return goPackage({
                name, version, source, folder: path.join(home, ours), note: `The Noir Authors changed it. The changed files are in the source of this app${address && ` (${address})`}, in engine/third_party.`,
                blocked: !address && 'we changed it, and its licence wants the changed files to be public',
            });
        }
        // In the names of the folders a capital letter is ! and the small one.
        const folder = `${name}@${version}`.replace(/[A-Z]/g, (letter) => `!${letter.toLowerCase()}`);
        return goPackage({ name, version, source, folder: path.join(goSays('GOMODCACHE'), folder) });
    });
    return [
        goPackage({
            name: 'Streaming server (noir-engine.exe), built on Rivulet Engine', folder: home,
            version: lines.find(([kind]) => kind === 'mod')[2], source: 'https://github.com/rivulet-kodi/rivulet-engine',
        }),
        goPackage({ name: 'Go', version: lines[0][0].split(' ').pop(), folder: go, source: 'https://go.dev' }),
        ...modules.sort(byName),
    ];
}

function programs({ packages }) {
    const run = (name, ...values) => execFileSync(path.join(SHELL, 'bin', name), values, { encoding: 'utf8' });
    const ffmpeg = run('ffmpeg.exe', '-version');
    if (!/--enable-gpl.*--enable-version3/.test(ffmpeg)) fail('FFmpeg was built in another way: read its licence again');
    const mpv = fs.readFileSync(path.join(SHELL, 'libmpv-2.dll'), 'latin1').match(/mpv (v[0-9][\x21-\x7e]*)/)?.[1];
    if (!mpv) fail('libmpv-2.dll does not say its version');
    const webview2 = path.dirname(packages.find(({ name }) => name === 'webview2-sys').manifest_path);
    const loader = fs.readdirSync(webview2).find((name) => name.startsWith('Microsoft.Web.WebView2'));
    return [
        {
            name: 'mpv (libmpv-2.dll)', version: mpv, license: 'GPL-2.0-or-later', texts: [standard('GPL-2.0')],
            source: 'https://github.com/mpv-player/mpv',
        },
        {
            name: 'FFmpeg (ffmpeg.exe, ffprobe.exe and their libraries)', version: ffmpeg.match(/version (\S+)/)[1],
            license: 'GPL-3.0-or-later', texts: [standard('GPL-3.0')], source: 'https://github.com/jellyfin/jellyfin-ffmpeg',
        },
        {
            name: 'Microsoft Visual C++ runtime (vcruntime140.dll, vcruntime140_1.dll)',
            note: 'Microsoft lets programs bring these files along.',
            source: 'https://learn.microsoft.com/visualstudio/releases/2022/redistribution',
        },
        {
            name: 'Microsoft Edge WebView2 loader', license: 'BSD-3-Clause',
            texts: [read(path.join(webview2, loader, 'LICENSE.txt'))], source: 'https://aka.ms/webview2',
        },
    ];
}

function app(web) {
    const gpl = standard('GPL-2.0');
    return [
        {
            name: 'Web UI, built on stremio-web', version: readJson(path.join(web, 'package.json')).version, license: 'GPL-2.0',
            texts: [`Copyright (C) 2017-2026 Smart code 203358507\nCopyright (C) 2026 The Noir Authors\n\n${gpl}`],
            source: 'https://github.com/Stremio/stremio-web',
        },
        {
            name: 'Windows shell', version: read(path.join(SHELL, 'Cargo.toml')).match(/^version = "(.+)"/m)[1], license: 'GPL-2.0-or-later',
            texts: [`Copyright (C) 2026 The Noir Authors\n\n${gpl}`],
            note: 'It began as a copy of stremio-shell-ng by Smart Code OOD (https://github.com/Stremio/stremio-shell-ng) and was written anew since then.',
            source: ourSource(web),
        },
    ];
}

function fontsAndPictures(web) {
    const fonts = path.join(web, 'assets', 'fonts');
    const licences = path.join(fonts, 'licenses');
    const shaders = path.join(SHELL, 'src', 'stremio_app', 'upscaler', 'shaders');
    const font = (name, file, source) => ({ name, license: 'OFL-1.1', texts: [read(path.join(licences, file))], source });
    return [
        font('Newsreader', 'Newsreader-OFL.txt', 'https://github.com/productiontype/Newsreader'),
        font('Noto Sans Arabic', 'NotoSansArabic-OFL.txt', 'https://github.com/notofonts/arabic'),
        font('Plus Jakarta Sans', 'PlusJakartaSans-OFL.txt', 'https://github.com/tokotype/PlusJakartaSans'),
        font('Sofia Sans Semi Condensed', 'SofiaSansSemiCondensed-OFL.txt', 'https://github.com/lettersoup/Sofia-Sans'),
        {
            name: 'Twemoji (the flags)', license: 'CC-BY-4.0', source: 'https://github.com/twitter/twemoji',
            note: 'Copyright 2020 Twitter, Inc and other contributors. https://creativecommons.org/licenses/by/4.0/',
        },
        { name: 'Anime4K', license: 'MIT', texts: [read(path.join(shaders, 'LICENSE-Anime4K'))], source: 'https://github.com/bloc97/Anime4K' },
        { name: 'ArtCNN', license: 'MIT', texts: [read(path.join(shaders, 'LICENSE-ArtCNN'))], source: 'https://github.com/Artoriuz/ArtCNN' },
        {
            name: 'Big Buck Bunny (the picture in the subtitle settings)', license: 'CC-BY-3.0', source: 'https://peach.blender.org/about/',
            note: 'Copyright 2008 Blender Foundation. https://creativecommons.org/licenses/by/3.0/',
        },
    ];
}

const escape = (text) => text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);

// Packages with exactly the same text share one entry.
function entries(parts) {
    const groups = new Map();
    for (const part of parts) {
        const text = [part.note, ...(part.texts ?? [])].filter(Boolean).join('\n\n\n');
        const key = text.replace(/\s+/g, ' ');
        groups.set(key, { text, parts: [...(groups.get(key)?.parts ?? []), part] });
    }
    return [...groups.values()].map(({ text, parts }) => {
        const names = parts
            .map(({ name, version, license, source }) => {
                const title = source ? `<a href="${escape(source)}">${escape(name)}</a>` : escape(name);
                return `<li>${title} ${escape(version ?? '')} <span>${escape(license ?? '')}</span></li>`;
            })
            .join('');
        return `<details><summary><ul>${names}</ul></summary><pre>${escape(text)}</pre></details>`;
    }).join('\n');
}

const STYLE = `
:root { color-scheme: dark; }
body { max-width: 60rem; margin: 0 auto; padding: 3rem 1.5rem; background: #0b0c0e; color: #c9cdd3; font: 1rem/1.6 'Segoe UI', sans-serif; }
h1, h2 { color: #f2f3f5; font-weight: 600; }
h2 { margin-top: 3rem; font-size: 1.15rem; }
a { color: #e4e7eb; }
details { margin: .5rem 0; border: 1px solid #24272c; border-radius: .6rem; background: #121417; }
summary { padding: .7rem 1rem; cursor: pointer; }
summary ul { display: inline; margin: 0; padding: 0; }
summary li { display: inline-block; margin-inline-end: 1.2rem; }
summary span { color: #8b929c; font-size: .85em; }
pre { margin: 0; padding: 1rem; border-top: 1px solid #24272c; overflow-x: auto; white-space: pre-wrap; font: .82rem/1.5 Consolas, monospace; }
`;

function page(sections) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Licenses</title>
<style>${STYLE}</style>
</head>
<body>
<h1>Licenses</h1>
<p>This app is built from the work of the people and projects below. Every part keeps its own license.</p>
<p lang="ar" dir="rtl">بُني هذا التطبيق من عمل الأشخاص والمشاريع أدناه، ولكل جزء منها رخصته.</p>
${sections.map(([title, parts]) => `<h2>${title}</h2>\n${entries(parts)}`).join('\n')}
</body>
</html>
`;
}

const byName = (first, second) => first.name.localeCompare(second.name, 'en');
const [web, file, mode] = process.argv.slice(2);
if (!web || !file || ![undefined, '--release', '--rehearsal'].includes(mode)) {
    fail('node setup/licenses.js <folder of the web UI> <page.html> [--release | --rehearsal]');
}
const shell = cargo();
const sections = [
    ['The app', app(web)],
    ['Programs that come with it', programs(shell)],
    ['Fonts, pictures and shaders', fontsAndPictures(web)],
    ['Libraries of the web UI', webPackages(web).sort(byName)],
    ['Libraries of the Windows shell', crates(shell).sort(byName)],
    ['Our streaming server and its libraries', engine(ourSource(web))],
].filter(([, parts]) => parts.length > 0);
const parts = sections.flatMap(([, parts]) => parts);
const unknown = parts.filter(({ license }) => license && !namesIn(license).every((name) => KNOWN.has(name)));
if (unknown.length > 0) {
    fail(`Read these licences, and add them to the list: ${unknown.map(({ name, license }) => `${name} (${license})`).join(', ')}`);
}
const blocked = parts.filter(({ blocked }) => blocked).map(({ name, blocked }) => `  ${name}: ${blocked}`);
if (blocked.length > 0) console.warn(`These must not be given to other people yet:\n${blocked.join('\n')}`);
if (blocked.length > 0 && mode === '--release') process.exit(1);
fs.writeFileSync(file, page(sections));
console.log(`${parts.length} parts in ${file}`);
