# UniFiles YouTube Music

Browse and play music from YouTube Music in UniFiles.

Requires UniFiles with media plugin API v3. For an existing installation, use **Update** in Media sources.

## Install

1. In UniFiles, open **Media → Media sources → + → Install plugin**.
2. Paste this manifest URL:

   ```text
   https://github.com/monokaijs/unifiles-youtube-music/releases/latest/download/manifest.json
   ```

3. Tap **Install**, then return to **Media** and select the new source tab.

For regular YouTube, use [unifiles-youtube](https://github.com/monokaijs/unifiles-youtube). You can install both sources together.

## Fixed fork (2026-12-22)

Patched by cedrickfavour2000-source. v4.0.2 adds VISIONOS/MWEB clients, visitorData, ATV/OMV counterpart retry and a per-client diagnostic error. Upstream: https://github.com/monokaijs/unifiles-youtube-music (MIT, all credit to monokaijs).
YouTube stopped returning direct audio URLs to the plain ANDROID InnerTube client, so playback failed with
"YouTube did not provide a supported direct audio stream". This fork tries ANDROID_VR, IOS, ANDROID and
TVHTML5_SIMPLY in turn and falls back to the IOS HLS manifest. Installs side by side with the official plugin.

Install: https://github.com/cedrickfavour2000-source/unifiles-youtube-music-fix/releases/latest/download/manifest.json
