// Copyright (C) 2026 The Noir Authors

/* global describe, expect, it */

const loadSource = require('./loadSource');

const { readFileType } = loadSource('src/common/FileDrop/utils.ts');

const toBuffer = (...parts) => {
    const bytes = Buffer.concat(parts.map((part) => Buffer.from(part)));
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
};

describe('a file that is dropped on the window', () => {
    it('is known by its name', () => {
        expect(readFileType('Film.SRT', toBuffer('anything'))).toBe('application/x-subrip');
        expect(readFileType('a.b.ass', toBuffer(''))).toBe('text/x-ssa');
        expect(readFileType('one.vtt', toBuffer(''))).toBe('text/vtt');
        expect(readFileType('one.torrent', toBuffer(''))).toBe('application/x-bittorrent');
    });

    it('is known by how it starts when the name says nothing', () => {
        const mark = [0xef, 0xbb, 0xbf];
        expect(readFileType('ترجمة.txt', toBuffer(mark, '0\r\n00:00:01,000 --> 00:00:02,000\r\nنعم'))).toBe('application/x-subrip');
        expect(readFileType('one', toBuffer(mark, 'WEBVTT'))).toBe('text/vtt');
        expect(readFileType('one.txt', toBuffer('[Script Info]\nTitle: x'))).toBe('text/x-ssa');
        expect(readFileType('one', toBuffer('d8:announce3:abc'))).toBe('application/x-bittorrent');
    });

    it('is nothing that the app can use otherwise', () => {
        expect(readFileType('film.mkv', toBuffer([0x1a, 0x45, 0xdf, 0xa3]))).toBe(null);
        expect(readFileType('notes.txt', toBuffer('1\nmilk'))).toBe(null);
        expect(readFileType('dear.txt', toBuffer('dear you'))).toBe(null);
    });
});
