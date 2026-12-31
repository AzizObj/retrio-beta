// Copyright (C) 2026 The Noir Authors

import readText from './readText';

// What the name of a file says, for whoever wants to know what is in it.

// Where the words about the file begin, and the title of the episode ends.
const FACT = '\\d{3,4}[pi]|4k|uhd|sdr|hdr\\d*|x26[45]|h[ ._]?26[45]|hevc|avc|av1|xvid|divx|10-?bit|blu-?ray|b[dr]-?rip|bd-?remux|remux|web-?dl|web-?rip|hd-?tv(?:rip)?|dvd(?:-?rip)?|amzn|dsnp|hmax|ddp\\d?|dts|e?ac3|aac|flac';
// These can be words of a title too, so they count only with another one after them, or at the end.
const LANGUAGE = 'french|truefrench|vostfr|german|spanish|castellano|latino|italian|hindi|arabic|multi|dual';
const EDITION = 'web|nf|hulu|atvp|pcok|repack|proper|internal|extended(?:[ ._-]cut)?|uncut|unrated|remastered|hybrid|dv|dovi|subbed|dubbed';
const [BEFORE, AFTER] = ['(?:^|[ ._([-])', '(?=$|[ ._)\\]-])'];
const FACTS = new RegExp(`${BEFORE}(?:${FACT})${AFTER}`, 'i');
const ALL_FACTS = new RegExp(`${BEFORE}(?:(?:${FACT})|(?:${LANGUAGE}|${EDITION})(?=[ ._)\\]([-]+(?:${FACT}|${LANGUAGE}|${EDITION})${AFTER}|[ ._)\\]-]*$))${AFTER}`, 'i');
// "5.1" and "7.1", when what comes next is about the file too. "Rocky.2.1080p" has none.
const CHANNELS = new RegExp(`(?<!\\d|\\d[ ._])[1-7][ ._][0-2](?!\\d)(?=ch|[ ._)\\]-]*(?:$|(?:${FACT})${AFTER}))`, 'gi');
// Some releases say the language before the title.
const TAG = new RegExp(`^(?:${LANGUAGE}|proper|repack|hybrid)$`);

const EXTENSION = /\.(?:mkv|mp4|avi|m4v|mov|wmv|ts|m2ts|webm|flv|mpe?g)$/i;
// Every file of a release has another one of these.
const CHECKSUM = /\[[\da-f]{8}\]/gi;

const plain = (text: string) => readText(text)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    // "Coffee & Bread" is "Coffee and Bread" in one name and "Coffee Bread" in another.
    .replace(/\band\b/g, '')
    .replace(/ +/g, ' ')
    .trim();

const WEB = /https?:\/\//i;
// "?token=...", which can be a key of the person. A title can end with a question mark too.
const QUERY = /[?&#][\w.-]+=[\s\S]*$/;

// The name of the file, or the line of the description that an add-on writes it in.
const getName = ({ behaviorHints, description, title }: Stream): string => {
    const lines = `${description ?? ''}\n${title ?? ''}`.split('\n');
    const name = behaviorHints?.filename || (lines.find((line) => EXTENSION.test(line.trim())) ?? '');
    // What comes after the path of a link can be a key.
    const path = WEB.test(name) ? name.replace(/[?#].*$/, '') : name;
    // The folder before the file is about the whole series.
    return readText(path).replace(QUERY, '').replace(/^[\s\S]*[\\/]/, '').trim().replace(EXTENSION, '').replace(CHECKSUM, '');
};

export { ALL_FACTS, CHANNELS, FACTS, TAG, getName, plain };
