# Notice

Retrio is made of parts that began in other projects. Each folder keeps the licence it came with, and what we changed is
under the same one.

| Folder | Began as | Licence |
| --- | --- | --- |
| `web` | [stremio-web](https://github.com/Stremio/stremio-web) | GPL-2.0, see `web/LICENSE.md` |
| `shell` | [stremio-shell-ng](https://github.com/Stremio/stremio-shell-ng), written anew since then | GPL-2.0 or later, see `shell/LICENSE.md` |
| `engine` | [rivulet-engine](https://github.com/rivulet-kodi/rivulet-engine) | MIT, see `engine/LICENSE` |
| `engine/third_party/torrent` | [anacrolix/torrent](https://github.com/anacrolix/torrent), changed by us | MPL-2.0, see the file there |
| `core` | [stremio-core](https://github.com/Stremio/stremio-core) | MIT, see `core/LICENSE.md` |

The installed app also carries two programs that we did not change:

| Program | Version | Licence | Source |
| --- | --- | --- | --- |
| mpv (`libmpv-2.dll`) | v0.41.0-524-g5921fe50b | GPL-2.0 or later | [mpv-player/mpv](https://github.com/mpv-player/mpv/tree/5921fe50b) |
| FFmpeg (`ffmpeg.exe`, `ffprobe.exe` and their libraries) | 4.4.1-Jellyfin | GPL-3.0 or later | [jellyfin/jellyfin-ffmpeg](https://github.com/jellyfin/jellyfin-ffmpeg/tags) |

Many smaller libraries are inside as well. The page `licenses.html` inside every installed copy names each
of them with its licence.

Film data comes from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
