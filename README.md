# YT Customizer

A free browser extension that lets you arrange YouTube the way you want.
No ads, no tracking, nothing collected.

Website: <https://yt-customizer.pages.dev>

## What it does

- **Videos per row**: pick the number for Home, Subscriptions, channel pages and search results.
- **A tidy side panel**: Subscriptions and your own buttons at the top, your channels below, nothing else.
- **Hide what you don't use**: Shorts, shelves, comments, recommendations beside a video, buttons in the top bar. One switch for each.
- **Watched videos**: show, dim or hide them.
- **A calmer look**: titles in normal case, and a real frame from the video in place of the made-up picture.
- **Block lists**: channels and words.
- **Player defaults**: start speed (also per channel), picture quality, theater mode, no autoplay of the next video.
- **Preset buttons**: up to six set-ups, switched with small round buttons in YouTube's top bar.
- **Backup**: every setting in one file.

Everything has its own switch, and everything starts off.

**It is not an ad blocker.** Ads are never hidden. Promoted results in search can be marked
with a red bracket, and that is all.

## Privacy

The extension sends nothing to the developer or to anyone else. It has no analytics and
needs no account. It runs only on YouTube's own pages and asks the browser for one
permission: to store your settings. You can read the code here to check.

## Install

- Chrome, Brave, Edge: [Chrome Web Store](https://chromewebstore.google.com/detail/yt-customizer/dfbdeipgegdphojdbojljafinmbppeic)
- Firefox on a computer: [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/yt-customizer/)
- Android: the app, see below

## Try it from the source

1. Download this repository (Code → Download ZIP) and unpack it.
2. Chrome, Brave, Edge: open `chrome://extensions`, switch on **Developer mode**, press
   **Load unpacked** and choose the `extension-dev` folder.
3. Firefox: run `node tools/package.mjs --unpacked` and load `dist/firefox` from
   `about:debugging` → This Firefox → Load Temporary Add-on.

## Android app

A small browser for YouTube with the extension built in (it uses Mozilla's GeckoView
engine). Download the newest `.apk` from
[Releases](https://github.com/tenebris-collective/yt-customizer/releases/latest): the `arm64` file is the one for
phones. Android asks once whether your browser may install apps; after that, open the file.
From version 0.4 on the app updates itself: once a day, on Wi-Fi and while charging, it looks
here for a new version. It sends nothing about you, and you can switch it off (Settings →
Updates of the app). Your settings and sign-in stay.

## What is in here

| Folder | What |
|---|---|
| `extension-dev/` | The extension's source (Manifest V3, plain JavaScript, no build step, no packages). |
| `android-test/` | An Android browser app (GeckoView) that shows YouTube with the extension built in. |
| `tools/` | Test, health-check and packaging tools. |
| `website/` | The one-page website. |
| `CLAUDE.md` | The maintainer's guide: how the parts fit, the rules, how to test and publish. |

When YouTube changes its pages, `node tools/health.mjs lint` and the other `health.mjs`
runs show which part of the extension lost what it needs. See `CLAUDE.md`.

## Support

YT Customizer is free and stays free. If you like it, you can support the work at
<https://ko-fi.com/ytcostumizer>.

## Licence

Copyright © 2026 the YT Customizer author.

YT Customizer is free software: you can redistribute it and/or modify it under the terms of
the GNU General Public License, version 3, as published by the Free Software Foundation.
It comes with no warranty. The full text is in [LICENSE](LICENSE).

In short: you may copy and change it, and a changed version that you pass on must stay
open source under the same licence.

The pictures in `extension-dev/emotes/` are emotes from 7TV made by their own authors; they
are not covered by this licence.

---

YT Customizer is an independent project. It is not affiliated with, endorsed by or
sponsored by YouTube or Google. YouTube is a trademark of Google LLC.
