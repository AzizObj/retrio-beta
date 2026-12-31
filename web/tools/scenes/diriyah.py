"""The fortress of Diriyah. The model and its light are in diriyah.cl, and the graphics card follows the rays."""
import sys
from pathlib import Path
import numpy as np
from core import H, W

HERE = Path(__file__).resolve().parent
RAYS = 150


def soft_limit(light, top):
    """The last fifth before the limit is reached slowly, so nothing looks cut."""
    share = light / top
    return top * np.where(share < 0.8, share, 1 - 0.2 * np.exp(-np.maximum(share - 0.8, 0) / 0.2))


def diriyah():
    # The scenes without a model in OpenCL can still be drawn on a computer without it.
    sys.path.append(str(HERE.parent / 'brand'))
    from light import Dev
    card = Dev()
    card.build((HERE / 'diriyah.cl').read_text(), '')
    light = card.run(W, RAYS, H)[..., 0]
    # The left side stays in the shade of the evening, as the pages have their lists there.
    top = np.interp(np.linspace(0, 1, W), [0.24, 0.45], [0.2, 1])
    return soft_limit(light, top) ** 0.85
