// Copyright (C) 2026 The Noir Authors

/* global describe, it, expect, jest */

const EventEmitter = require('eventemitter3');
const loadSource = require('./loadSource');

const { noteListeners, stopListening } = loadSource('src/routes/Player/useShellTransport.ts');

describe('what the video hears from the shell', () => {
    it('ends with its player, and nobody else loses a word', () => {
        const events = new EventEmitter();
        const shell = { active: true, send: jest.fn(), on: (name, listener) => events.on(name, listener), off: (name, listener) => events.off(name, listener) };
        const heard = { app: 0, films: 0 };
        shell.on('mpv-prop-change', () => heard.app++);

        for (let film = 0; film < 3; film++) {
            const listening = [];
            const transport = noteListeners(shell, listening);
            transport.on('mpv-prop-change', () => heard.films++);
            transport.on('mpv-event-ended', () => heard.films++);
            transport.send('mpv-observe-prop', 'time-pos');
            events.emit('mpv-prop-change');
            stopListening(shell, listening);
        }
        events.emit('mpv-prop-change');
        events.emit('mpv-event-ended');

        expect(heard).toEqual({ app: 4, films: 3 });
        expect(shell.send).toHaveBeenCalledTimes(3);
    });
});
