"""Draws the gray scenes of the themes. The app colors them with the palette of each theme.

Usage: python render.py [scene ...]
"""
import sys
import time
from pathlib import Path
import numpy as np
from PIL import Image
import diriyah
import landmarks

SCENES = {name: getattr(module, name) for module, names in [
    (diriyah, ['diriyah']),
    (landmarks, ['alula', 'reef']),
] for name in names}
TARGET = Path(__file__).resolve().parents[2] / 'assets' / 'scenes'

if __name__ == '__main__':
    TARGET.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or SCENES:
        start = time.time()
        picture = np.clip(SCENES[name](), 0, 1)
        path = TARGET / f'{name}.webp'
        image = Image.fromarray((picture * 255 + 0.5).astype(np.uint8))
        image.save(path, quality=84, method=6)
        print(name, f'{time.time() - start:.0f}s', f'{path.stat().st_size // 1024} KB', f'mean {picture.mean():.2f}', flush=True)
