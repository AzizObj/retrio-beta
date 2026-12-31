"""AlUla and the Red Sea. Each model is in its own .cl file; shapes.cl comes before it and rays.cl after it."""
import sys
from pathlib import Path
import numpy as np
from core import W

HERE = Path(__file__).resolve().parent
RAYS = 90


def _draw(name, left):
    sys.path.append(str(HERE.parent / 'brand'))
    from light import Dev
    card = Dev()
    card.build(''.join((HERE / f'{part}.cl').read_text() for part in ('shapes', name, 'rays')), '')
    light = card.run(W, RAYS, W * 11 // 16)[..., 0]
    light = np.where(light < .8, light, .8 + .2 * (1 - np.exp(-np.maximum(light - .8, 0) / .2))) ** .85
    # The left side is darker, as the pages have their lists there. The last part before white is reached slowly.
    top = np.interp(np.linspace(0, 1, W), [.2, .5], [left, 1.])
    share = light / top
    return top * np.where(share < .6, share, 1 - .4 * np.exp(-np.maximum(share - .6, 0) / .4))


def alula():
    return _draw('alula', 1.)


def reef():
    return _draw('reef', .34)
