# YT Customizer: guide for the maintainer

This file is for the AI agent that maintains this project. You start with no memory of the
code: read this first. The owner is not a programmer; they describe what they see and you
find, fix, test and publish. Write to them in short, simple English.

## What it is

- A browser extension (Manifest V3) that customizes YouTube: videos per row, a tidy side
  panel, hiding parts of pages, blocking channels and words, calm titles and thumbnails,
  player defaults, preset buttons in the top bar, donation reminders.
- An Android browser app ("YT", GeckoView) that shows YouTube with the same extension built in.
- No ads, no data collection, no paid version. The extension makes no requests of its own.

The source is public at `https://github.com/tenebris-collective/yt-customizer` (GPL-3.0). The
project folder is a git repository; the author is set in the repo's own git config. Push
only when the owner asks, and never add anything the `.gitignore` keeps out (test browser
profiles, built apps, keys).

## Folders

| Path | What |
|---|---|
| `extension-dev\` | The working copy. **All edits go here.** |
| `extension\` | The published copy. Written only by `node tools\publish.mjs`. The signed-in test browser and the real Android app load it. |
| `dist\` | Packages. `dist\chromium\` is loaded **live by the owner's own Brave** and updates itself: only tested, published builds go there (`package.mjs` enforces it). |
| `android-test\` | The Android app (Java). Flavors: `full` (real app, bundles `extension\`), `dev` and `guest` (test apps, bundle `extension-dev\`). |
| `tools\` | Test and build tools (below). |
| `website\` | The one-page website for Cloudflare Pages (plain HTML, CSS, one script; no outside files, strict CSP in `_headers` and in the page). Live at `https://yt-customizer.pages.dev` (a classic Pages project; no account name in the address). Update it with `npx --yes wrangler@latest pages deploy website --project-name yt-customizer --branch main --commit-dirty=true` (Wrangler is signed in on this PC by the owner; set `WRANGLER_SEND_METRICS=false`; never print the account's email or id). Preview: the `yt-customizer-website` entry in `..\.claude\launch.json`. The donation address is in `index.html` three times. |

### Scripts of the extension (`extension-dev\src\`)

Two worlds: MAIN-world scripts run inside YouTube's page and can read its components and
data; isolated scripts are the extension's side (storage, messages). They talk only through
`data-ytc-settings` / `data-ytc-lists` attributes on `<html>` and `ytc-*` events.

| Site | MAIN world | Isolated |
|---|---|---|
| Desktop `www.youtube.com` | `page.js` (videos per row), `page-guide.js` (side panel, logo), `page-cards.js` (marks on cards, blocking, calm), `page-player.js` (player) | `settings.js`, `presets.js`, `support.js`, `content.js` (all CSS rules, status for the popup) |
| Phone `m.youtube.com` | `m-cards.js`, `m-player.js`, `m-bar.js` (bottom bar, logo), `m-video.js` (Back closes panels, Save button, live chat) | `settings.js`, `presets.js`, `support.js`, `m-feeds.js` (CSS for feeds), `m-watch.js` (video page, gear button), `m-place.js` (Back keeps place), `m-content.js` |

`settings.js` holds every setting, its default and its cleaning (`clean`, `cleanLists`);
`popup\` is the settings page; `background.js` opens the settings and runs the self-update
of a folder copy.

## When YouTube changes something ("X stopped working")

1. `node tools\health.mjs lint` (no browser), then the runs that fit:
   `desktop-guest`, `desktop`, `phone-guest`, `phone`. Each FAIL names the feature, what
   YouTube no longer has, and the source file to open. `tools\yt-inventory.mjs` is the list
   behind it: every anchor the extension needs from YouTube, with a test.
2. Look at the live page with `tools\tb.mjs eval` (desktop) or `tools\gv.mjs eval` (app) to
   see what YouTube has now. The probes in `tools\*.js` (`measure.js`, `feeds.js`,
   `cards.js`, `guide.js`, `search.js`, `watch.js`, `m-*.js`) print counts and sizes.
3. Fix the code in the file named, **and update the check in `yt-inventory.mjs` in the same
   edit** (its `test` and its `uses` texts), so the inventory always describes the code.
   A new dependency on YouTube gets a new check.
4. Test (below), then publish.

**Keep the last versions (the owner's rule, 2026-12-24).** YouTube gives a new build of a page to
some visitors first, for weeks. So a fix ADDS the new build beside the old one and does not
replace it: the code looks at the page and uses what fits (`parts()` in `page-guide.js` reads two
builds of the side panel; a style rule simply lists both). At most three builds of one thing; with
a fourth, the oldest goes. Say in a comment when each build was first seen. The check in
`yt-inventory.mjs` passes when any build the code knows is there. Only builds that were really
seen are written, never guesses. `node tools\visitors.mjs` runs the signed-out desktop checks as
several new visitors and tells what fails for some of them.

The extension also flags its own trouble on the page: `ytc-guide-off`, `ytc-logo-off`,
`ytc-channels-off`, `ytc-search-off`, `ytc-bar-off` on `<html>`, `ytc-fallback` on a grid.
The health check prints them, and the popup shows a note for each.

Facts measured in 2026-12 that are easy to get wrong:
- Desktop channel page: the tabs in the data and the `yt-tab-shape` elements are the same
  number (the search field is one more in both). The Shorts tab is marked only then.
- Phone top bar `data-mode`: `browse`, `search` (results page: the bar holds the search
  box, no gear and no presets) and `searching` (while typing).
- Desktop top bar: `#start`, `#center` (search box), `#end` in a `space-between` row; the
  donation picture stands free in the middle of the gap, outside the row's flow.

## Rules that must never be broken

- **No ad blocking.** Ads and promoted results are never hidden, only marked. Every hiding
  rule that could meet an ad carries an ad guard (`AD_MARKS` / `NO_AD` in `content.js`,
  `AD_BOXES` / `AD_LABELS` in `m-feeds.js`, `AD_MARKS` in `m-watch.js`, `AD_DATA` in the
  card scripts). Speed and quality are not set during an ad. This is the owner's legal-risk
  decision.
- No requests of the extension's own to YouTube's internal interface, no sending of data
  anywhere, no faking of the browser's identity in the app or with signed-in profiles.
- Everything that hides or changes something has an on/off switch and starts off.
- **Signed-in places** (the test browser on port 9333, the Android apps `…browsertest` and
  `…browsertest.dev`, the owner's phone): never open or play a video, a Short or a preview,
  never search, never click account controls. Load Home, Subscriptions and
  `/feed/channels` only, print structure and counts, never names or titles, and take no
  screenshots of feeds. Anything that plays or searches is tested signed out
  (`tb.mjs --guest`, the `.guest` app).
- Never uninstall or clear the data of `com.ytcustomizer.browsertest` or `.dev`; only
  `adb install -r`. The owner's phone: install only when asked, never clear data.
- The owner's own Brave profiles are never touched. Stop only browsers you started.
- Passwords, accounts, store uploads and payments are the owner's own steps.
- `dist\chromium\` gets only tested, published builds (the owner's Brave runs it live).

## Testing

Desktop, `node tools\tb.mjs …` (Brave over DevTools, hidden and muted; never `--show`):
- `start --guest` / `stop --guest`: signed out, loads `extension-dev\`. Use for everything
  that plays or searches.
- `start` / `stop`: the signed-in test profile, loads the published `extension\`.
- `open <url>`, `eval "<js>" [--ext] --tab <url part>`, `front` (a hidden tab draws its
  top bar only after `front`), `size <w> <h>`, `shot <file>` (signed out only).
- `click "<css selector>"`: a real click. **The extension's own buttons on YouTube answer
  only real clicks** (`event.isTrusted`), so `.click()` in `eval` does nothing on them.
- The popup opens as a page: `chrome-extension://<id>/popup/popup.html?page`.

Android: start the emulator as a background task
(`& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -avd Pixel_9_Play -no-snapshot-load`),
stop it with `adb -s emulator-5554 emu kill`. Always name the device (`-s emulator-5554`,
or `ANDROID_SERIAL`): the owner's phone may be on a cable.
- Build (PowerShell): `$env:JAVA_HOME="$env:LOCALAPPDATA\Programs\Temurin\jdk-17.0.21+9"; $env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"; .\android-test\gradlew.bat -p android-test assembleGuestDebug --console=plain`
  (`Dev`, `Full`; `"-Pabi=arm64-v8a"` for a phone). APKs: `android-test\app\build\outputs\apk\<flavor>\debug\`.
- `node tools\gv.mjs eval|open|exteval … --pkg <app id>` looks into the app's pages.
  Real taps: `adb shell input tap x y` with x = (left + width/2) × devicePixelRatio,
  y = (mozInnerScreenY + top + height/2) × devicePixelRatio.
- The real app built for a phone has no remote inspection (`BuildConfig.DEVTOOLS`); built
  for the emulator it has.

Firefox desktop: `node tools\ff.mjs`; Mozilla's check: `npx --yes web-ext lint -s dist/firefox`.

## Publishing

1. Test in `extension-dev\` (signed out), stop the test browsers.
2. `node tools\publish.mjs` (copies to `extension\`, new stamp).
3. `node tools\package.mjs --unpacked --published` (zips for the stores, `dist\chromium\`,
   `dist\firefox\`), then the lint above.
4. Signed-in check with the published build (`tb.mjs start`, Home/Subscriptions only).
5. App: build, `adb -s emulator-5554 install -r`, one APK at a time.

**The app other people download** is flavor `pub`, application id `com.ytcustomizer.app`
(never change it), built as `assemblePubRelease` (`"-Pabi=arm64-v8a"` for phones, default
`x86_64` to test on the emulator) and published on GitHub Releases
by the home server (below). Raise `appVersion` in `android-test\app\build.gradle` for every
release, and never make a release without its `app-update.json`: the apps look for that file. Its signing key is in
`..\yt-customizer-keys\` (outside the repository; never upload, print or move it; without it
no update can ever be made). The build switches the donation reminders' test mode off in
its own copy of the extension, so the owner's browser can stay in test mode. A release
build cannot be looked into with `gv.mjs`: test it on the emulator with taps and pictures
of the signed-out app.

**Test mode** (`SUPPORT_TEST` in `src\settings.js`) shows the donation notice on every page
and keeps the picture in the bar: for trying out only. It is `false` in the source since
2026-12-21, when the owner asked for the normal build in their own browser (before that
they had it switched on there). Should it ever be `true` again: what other people get
always has it off, because `package.mjs` switches it off inside the store zips and the
`pub` and `full` app builds inside their copies; the unpacked folders (`dist\chromium\`,
the owner's Brave) get the source as it is. Without the real donation address no store zip
is made.

## Automatic fixes (the home server)

The owner's server checks YouTube every morning. When a check fails, Claude there prepares a
fix, a separate job tests it signed out and signed in, a guard and a second reviewer judge
it, and it is pushed to `main` as "Automatic fix: ..." with the next version number and a
tag `v<version>` (the owner chose this, without approval by a person). It may only change
the scripts in `extension-dev\src` for the computer and the phone site (`content.js`, `page*.js`,
`m-*.js`) and `tools/yt-inventory.mjs`; anything about ads, settings or new files waits for a
person. The phone site is checked signed out, in the guest app on a simulated phone.
- **Before working here: `git pull --rebase`**, the server may have published since.
- Use version numbers above the newest `v*` tag.
- `tools/brave-update.mjs` (Windows task "YT Customizer update") brings a tagged version into
  `dist\chromium\`. The server also sends tagged versions to the Chrome and Firefox stores
  once a store has approved the first version.
- The app: when `appVersion` in `android-test\app\build.gradle` on `main` is higher than the
  newest release, the server builds, signs and releases it; installed apps update themselves
  (`Updates.java`, only in flavor `pub`). A fix in an `m-*.js` file raises it by itself. The
  extension's version must go up too, or the app keeps the old built-in extension.
- Once a week an AI tester uses the features like a person and reports what the scripts miss.

## Security notes

- Everything from the page is treated as untrusted: values the MAIN-world scripts send
  (`ytc-learn`, `ytc-speed`, `data-ytc-here`) pass through `cleanLists()`; nothing from a
  page or a file reaches `innerHTML`, a URL or CSS text unchecked; a backup file passes
  through `clean()` / `cleanLists()` / `presetOf()`.
- Known and accepted: YouTube's own scripts can read the settings and block lists from the
  `data-ytc-*` attributes (the MAIN-world scripts need them there).
- The app is still a debug build. Before it is given to other people it needs a release
  build with its own signing key (that changes the signature: the owner's installed app
  would have to be reinstalled, which is the owner's decision).

## Style of the code

Plain JavaScript, no build step, no packages. Comments say why, in plain words. Code that
runs inside YouTube's own functions (`page.js`, `page-guide.js`) must never throw into
them: wrap it and fall back to YouTube's value. One feature failing must not stop another.
