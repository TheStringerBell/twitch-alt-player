# Twitch Alt Player (fMP4 fork)

A personal fork of [Alternate Player for Twitch.tv](https://addons.mozilla.org/firefox/addon/twitch_5/)
by Alexander Choporov (CoolCmd), licensed under BSD 3-Clause (see `LICENSE`). Not affiliated with or
endorsed by the original author or Twitch.

## Changes from the original

- Plays fMP4 (CMAF) broadcasts. Twitch serves live streams as fMP4 with `#EXT-X-MAP`, which the
  original rejected with "This broadcast is encrypted". Truly encrypted streams are still unsupported.
- Own add-on ID (`twitch-alt-player@stringer.fork`) and name, so it can be installed next to the original.
- Crash reports are never sent to the original developer; the original's update check is disabled.

## Build

    ./build.sh        # -> dist/twitch-alt-player-<version>.zip

Bump `version` in `manifest.json` before every new signed build (AMO rejects reused versions).
