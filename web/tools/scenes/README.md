# Scenes

`render.py` draws the gray pictures in `assets/scenes`. The app gives them the colors of the theme, so one picture works with any palette.

```
pip install numpy numba scipy pillow
python render.py          # every scene
python render.py reef     # only one
```

- `core.py`: noise and the ray marcher (light, shadows, distance).
- `diriyah.py` and `diriyah.cl`: the fortress of Diriyah, for the Najd theme. It needs a graphics card with OpenCL, and uses `../brand/light.py` to talk to it.
- `landmarks.py`, `alula.cl` and `reef.cl`: the tomb of Qasr al-Farid in AlUla and a reef of the Red Sea. Each model is put between `shapes.cl` and `rays.cl`, and needs OpenCL like Diriyah.
