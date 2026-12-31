// Copyright (C) 2026 The Noir Authors

import type { Particles } from 'stremio/common/CustomThemes';
import { isWindowInUse, watchWindowInUse } from './windowInUse';

type Kind = {
    count: number,
    size: [number, number],
    // Speeds are in screens per second.
    drift: number,
    fall: number,
    power: number,
    blink: number,
    // The band of the screen where they live.
    top: number,
    bottom: number,
};

const KINDS: Record<Particles, Kind> = {
    dust: { count: 34, size: [1.2, 5], drift: 0.012, fall: -0.003, power: 0.3, blink: 0.5, top: 0, bottom: 1 },
    stars: { count: 30, size: [1, 2.6], drift: 0, fall: 0, power: 0.8, blink: 1.1, top: 0, bottom: 0.6 },
    glints: { count: 26, size: [1, 3], drift: 0.003, fall: 0, power: 0.7, blink: 1.6, top: 0.45, bottom: 1 },
};

const FRAME = 1000 / 30;
const SPRITE = 32;

const between = (low: number, high: number, share: number) => low + (high - low) * share;

const createSprite = (color: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SPRITE;
    const context = canvas.getContext('2d')!;
    const center = SPRITE / 2;
    const gradient = context.createRadialGradient(center, center, 0, center, center, center);
    gradient.addColorStop(0, `rgba(${color}, 1)`);
    gradient.addColorStop(0.3, `rgba(${color}, 0.5)`);
    gradient.addColorStop(1, `rgba(${color}, 0)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, SPRITE, SPRITE);
    return canvas;
};

// Draws until the returned function is called. It rests while the window is hidden or not in use.
// The color is "red, green, blue".
const startParticles = (canvas: HTMLCanvasElement, kind: Particles, color: string) => {
    const { count, size, drift, fall, power, blink, top, bottom } = KINDS[kind];
    const context = canvas.getContext('2d')!;
    const sprite = createSprite(color);
    const particles = Array.from({ length: count }, () => ({
        x: Math.random(),
        y: between(top, bottom, Math.random()),
        size: between(size[0], size[1], Math.random() ** 2.2),
        speed: between(0.5, 1.4, Math.random()),
        phase: Math.random() * Math.PI * 2,
        power: between(0.35, 1, Math.random()),
    }));

    let timer: number | null = null;
    let last = performance.now();

    const draw = () => {
        const now = performance.now();
        const elapsed = now - last;
        last = now;
        const seconds = Math.min(elapsed, 100) / 1000;
        const time = now / 1000;

        context.clearRect(0, 0, canvas.width, canvas.height);
        for (const particle of particles) {
            particle.x += (drift + Math.sin(time * 0.35 + particle.phase) * drift * 0.5) * particle.speed * seconds;
            particle.y += fall * particle.speed * seconds;
            if (particle.x > 1.02) particle.x = -0.02;
            if (particle.y < top - 0.02) particle.y = bottom + 0.02;
            if (particle.y > bottom + 0.02) particle.y = top - 0.02;

            // Fades at the edges of the band, so nothing pops in or out.
            const edge = fall === 0 ? 1 : Math.min(1, Math.max(0, Math.min(particle.y - top, bottom - particle.y) / 0.12 + 0.15));
            const pulse = blink === 0 ? 1 : 0.55 + 0.45 * Math.sin(time * blink * particle.speed + particle.phase);
            const width = particle.size * 3 * canvas.height / 900;
            context.globalAlpha = power * particle.power * pulse * edge;
            context.drawImage(sprite, particle.x * canvas.width - width / 2, particle.y * canvas.height - width / 2, width, width);
        }
    };

    const resize = () => {
        canvas.width = canvas.clientWidth;
        canvas.height = canvas.clientHeight;
        draw();
    };

    const update = () => {
        const active = isWindowInUse();
        if (active && timer === null) {
            // Nothing here is fast enough to have to meet the screen, which would wake the page 240 times a second.
            timer = window.setInterval(draw, FRAME);
        } else if (!active && timer !== null) {
            clearInterval(timer);
            timer = null;
        }
    };

    resize();
    update();
    window.addEventListener('resize', resize);
    const unwatch = watchWindowInUse(update);

    return () => {
        if (timer !== null) clearInterval(timer);
        window.removeEventListener('resize', resize);
        unwatch();
    };
};

export default startParticles;
