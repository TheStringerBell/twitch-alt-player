# Alt Player for Twitch

An alternative player for Twitch live streams, for Firefox.

This is a fork of [Alternate Player for Twitch.tv](https://addons.mozilla.org/firefox/addon/twitch_5/)
by Alexander Choporov (CoolCmd), licensed under the BSD 3-Clause license (see `LICENSE`).
It is not affiliated with or endorsed by the original author or by Twitch.

## Changes from the original

**Playback**
- Plays fMP4 (CMAF) broadcasts. Twitch serves live streams as fMP4 with `#EXT-X-MAP`, which the
  original rejected with "This broadcast is encrypted". Truly encrypted streams are still unsupported.
- HEVC and AV1 (1440p / Enhanced Broadcasting) when the browser can decode them, with codec
  switching between qualities.
- Chat panel opens automatically when a stream is opened.

**New features**
- Followed channels popup (heart button in the top bar): your followed channels that are live,
  sorted by viewers. Click to switch, middle-click to open in a new tab. The list is preloaded so
  the popup opens instantly.
- Split view: watch two streams at once, side by side or stacked, each with its own controls,
  with one shared chat column that follows whichever stream's chat button you press. Open it with
  the split button next to a channel in the followed popup.
- Twitch Drops progress works (the watch-time event now carries the fields Twitch expects).
- Optional BetterTTV and 7TV emotes in the chat (Settings → Chat, off by default). Emote lists are cached
  for hours (global 24 h, channel 6 h), images are cached by the browser.

**Privacy and security**
- No requests or links to the original author's servers (no update check, no crash reports,
  no donate/privacy links).
- Twitch pages (chat, popouts) are allowed to load in a frame only inside this extension's own
  pages. In the original, any website could embed your logged-in Twitch chat.

**Other**
- Own add-on ID (`twitch-alt-player@stringer.fork`), name and icon, so it can be installed next
  to the original.
- Code identifiers, settings keys, log messages and code comments translated from Russian to English.
  The statistics panel tooltips are still in Russian.

## What is sent to Twitch

Unless you turn on BetterTTV / 7TV emotes, the extension talks only to Twitch and its video servers, using your Twitch login cookie:
the usual stream requests, a "minute-watched" event once a minute (needed for channel points,
watch streaks and Drops) and ad-impression events for ad breaks it hides.
`autoclaim.js` clicks the channel points bonus chest on twitch.tv pages.
With BetterTTV / 7TV emotes on, it also fetches emote lists from `api.betterttv.net` and `7tv.io` (global,
and the channel whose chat you open) and emote images from `cdn.betterttv.net` and `cdn.7tv.app`, so
BetterTTV and 7TV see your IP and those channels.

## Build

    ./build.sh        # -> dist/twitch-alt-player-<version>.zip

Bump `version` in `manifest.json` before every new signed build (AMO rejects reused versions).
`wasm.wasm` is built from `sources/wasm.wat` (see `sources/README`).
