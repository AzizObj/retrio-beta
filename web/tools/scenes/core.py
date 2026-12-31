"""Shared pieces of the scene renderer: noise, a height field and a small ray marcher."""
import math
import numpy as np
from numba import njit, prange

W, H = 2560, 1760

# The fields of the landscapes repeat, so they are big enough to keep their edges out of the view.
FIELD, SHIFT = 8192, 26.0


@njit(cache=True)
def _hash(x, y, seed):
    n = (x * 374761393 + y * 668265263 + seed * 2147483647) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0


@njit(cache=True)
def noise(x, y, seed):
    """Gradient noise, about -1 to 1."""
    xi, yi = math.floor(x), math.floor(y)
    xf, yf = x - xi, y - yi
    u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
    v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
    r = np.empty(4)
    for k in range(4):
        i, j = k & 1, k >> 1
        a = _hash(int(xi) + i, int(yi) + j, seed) * 6.2831853
        r[k] = math.cos(a) * (xf - i) + math.sin(a) * (yf - j)
    return 1.5 * ((r[0] * (1 - u) + r[1] * u) * (1 - v) + (r[2] * (1 - u) + r[3] * u) * v)


@njit(cache=True)
def fbm(x, y, octaves, seed, gain=0.5):
    total, size = 0.0, 1.0
    for k in range(octaves):
        total += size * noise(x, y, seed + k)
        x, y = 0.8 * x * 2.03 - 0.6 * y * 2.03 + 3.1, 0.6 * x * 2.03 + 0.8 * y * 2.03 + 7.7
        size *= gain
    return total


@njit(cache=True)
def ridged(x, y, octaves, seed):
    total, size, weight = 0.0, 0.5, 1.0
    for k in range(octaves):
        n = 1 - abs(noise(x, y, seed + k))
        n = n * n * weight
        weight = min(1.0, max(0.0, n * 1.9))
        total += n * size
        x, y = 0.8 * x * 2.07 - 0.6 * y * 2.07 + 1.3, 0.6 * x * 2.07 + 0.8 * y * 2.07 + 5.1
        size *= 0.5
    return total


@njit(cache=True)
def sample(field, x, z, scale):
    n = field.shape[0]
    fx, fz = (x * scale) % n, (z * scale) % n
    i, j = int(fx), int(fz)
    a, b = fx - i, fz - j
    i1, j1 = (i + 1) % n, (j + 1) % n
    i, j = i % n, j % n
    return (field[j, i] * (1 - a) + field[j, i1] * a) * (1 - b) + (field[j1, i] * (1 - a) + field[j1, i1] * a) * b


@njit(parallel=True, cache=True)
def march(field, scale, cam, pitch, focal, sun, far, top):
    """Returns distance (or -1 for the sky), direct light, facing ratio, slope and glint for every pixel."""
    out = np.zeros((H, W, 5), np.float32)
    cp, sp = math.cos(pitch), math.sin(pitch)
    for py in prange(H):
        for px in range(W):
            u, v = (px - W / 2) / W, (H / 2 - py) / W
            dx, dy, dz = u, v * cp - focal * sp, focal * cp + v * sp
            length = math.sqrt(dx * dx + dy * dy + dz * dz)
            dx, dy, dz = dx / length, dy / length, dz / length
            t, last, hit = 0.2, 0.2, False
            while t < far:
                y = cam[1] + dy * t
                if y > top and dy >= 0:
                    break
                gap = y - sample(field, cam[0] + dx * t, cam[2] + dz * t, scale)
                if gap < 0:
                    hit = True
                    break
                last = t
                t += max(0.004 * t, gap * 0.35, 0.01)
            if not hit:
                out[py, px, 0] = -1
                continue
            for _ in range(12):
                mid = (last + t) / 2
                if cam[1] + dy * mid - sample(field, cam[0] + dx * mid, cam[2] + dz * mid, scale) < 0:
                    t = mid
                else:
                    last = mid
            x, z = cam[0] + dx * t, cam[2] + dz * t
            e = max(0.012, 0.0016 * t)
            h = sample(field, x, z, scale)
            nx = sample(field, x - e, z, scale) - sample(field, x + e, z, scale)
            nz = sample(field, x, z - e, scale) - sample(field, x, z + e, scale)
            ny = 2 * e
            length = math.sqrt(nx * nx + ny * ny + nz * nz)
            nx, ny, nz = nx / length, ny / length, nz / length
            direct = max(0.0, nx * sun[0] + ny * sun[1] + nz * sun[2])
            shade, s = 1.0, 0.05 + 0.004 * t
            while s < 12 and shade > 0.01:
                y = h + sun[1] * s + 0.004
                if y > top:
                    break
                shade = min(shade, 10 * (y - sample(field, x + sun[0] * s, z + sun[2] * s, scale)) / s + 0.35)
                s *= 1.13
            shade = max(0.0, min(1.0, shade))
            dot = dx * nx + dy * ny + dz * nz
            rx, ry, rz = dx - 2 * dot * nx, dy - 2 * dot * ny, dz - 2 * dot * nz
            out[py, px, 0] = t
            out[py, px, 1] = direct * shade
            out[py, px, 2] = -dot
            out[py, px, 3] = ny
            out[py, px, 4] = max(0.0, rx * sun[0] + ry * sun[1] + rz * sun[2])
    return out


def direction(azimuth, height):
    a, h = math.radians(azimuth), math.radians(height)
    return np.array([math.sin(a) * math.cos(h), math.sin(h), math.cos(a) * math.cos(h)])


def grid():
    """Both axes use the width as the unit, so a circle stays round. y ends at H / W."""
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    return x / W, y / W


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)
