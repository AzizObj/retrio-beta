# Shaders of the anime upscaler

Everything here is free to use and to share: the two `AutoDownscalePre` files are in the public domain, and the others
have the MIT licence. The licences are in this folder and at the top of every file.

| Files | From | Version |
|---|---|---|
| `ArtCNN_C4F16_DS.glsl` | https://github.com/Artoriuz/ArtCNN (`GLSL/`) | `0837e5326e710f49e2ab0a8d995da0708047442e` |
| `Anime4K_*.glsl` | https://github.com/bloc97/Anime4K (`glsl/`) | `7684e9586f8dcc738af08a1cdceb024cc184f426` |

The Anime4K files are unchanged. The ArtCNN file went through `convert.py`:

    python convert.py <original.glsl> ArtCNN_C4F16_DS.glsl

Windows needs more than 20 seconds to prepare the original, and the picture stands still for that time. Without
shared memory it is about one second. The weights are the same, and so is every pixel of the result. The new file also
starts to work at 1.2 times the size instead of 1.3.
