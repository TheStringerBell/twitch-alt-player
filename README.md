# Twitch Alt Player (fMP4 fork)

A personal fork of [Alternate Player for Twitch.tv](https://addons.mozilla.org/firefox/addon/twitch_5/)
by Alexander Choporov (CoolCmd), licensed under BSD 3-Clause (see `LICENSE`). Not affiliated with or
endorsed by the original author or Twitch.

## Changes from the original

- Plays fMP4 (CMAF) broadcasts. Twitch serves live streams as fMP4 with `#EXT-X-MAP`, which the
  original rejected with "This broadcast is encrypted". Truly encrypted streams are still unsupported.
- Own add-on ID (`twitch-alt-player@stringer.fork`) and name, so it can be installed next to the original.
- HEVC and AV1 (1440p / Enhanced Broadcasting) when the browser can decode them, with codec switching between qualities.
- No requests or links to the original author's servers (no update check, no crash reports, no donate/privacy links).
- Code identifiers, DOM ids/classes and settings keys translated from Russian to English.
  Log messages and statistics tooltips are still in Russian.

## Build

    ./build.sh        # -> dist/twitch-alt-player-<version>.zip

Bump `version` in `manifest.json` before every new signed build (AMO rejects reused versions).
