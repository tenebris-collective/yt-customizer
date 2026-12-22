# Store listing texts

Copy and paste these into the store forms.

## Firefox (addons.mozilla.org)

**How to distribute:** On this site.

**File to upload:** `dist\yt-customizer-0.1.0-firefox.zip`

**Compatible with:** tick both *Firefox* and *Firefox for Android*.

**Do you need to submit source code?** No. (The code is not minified, bundled or generated.)

**Name**

    YT Customizer

**Summary** (the short text under the name)

    Arrange YouTube your way: choose videos per row, tidy the side panel, hide Shorts, comments and other parts you don't use, block channels and words, set player defaults. Free, no tracking. Not an ad blocker.

**Description**

    YT Customizer lets you arrange YouTube the way you want. Everything has its own switch, and everything starts switched off.

    WHAT YOU CAN CHANGE
    • Videos per row: pick the number for Home, Subscriptions, channel pages and search results.
    • A tidy side panel: Subscriptions and your own buttons at the top, your channels below, nothing else.
    • Hide what you don't use: Shorts, shelves, comments, the recommendations beside a video, buttons in the top bar.
    • Watched videos: show, dim or hide them.
    • A calmer look: titles in normal case, and a real frame from the video in place of the made-up picture.
    • Block lists: block channels and words.
    • Player defaults: start speed (also one per channel), picture quality, theater mode, no autoplay of the next video.
    • Preset buttons: save up to six set-ups and switch between them with small round buttons in YouTube's top bar.
    • Backup: save every setting to a file and load it in another browser.

    Works on the desktop site and on the mobile site (Firefox for Android).

    NOT AN AD BLOCKER
    YT Customizer never hides ads. It can mark promoted results in search with a red bracket so you can tell them apart, and that is all.

    PRIVACY
    No analytics, no tracking, no account. Nothing is sent to the developer or to anyone else. The extension works only on YouTube's own pages and asks for one permission: to store your settings.

    FREE AND OPEN SOURCE
    There is no paid version and there are no ads. The source code is public (GPL-3.0):
    https://github.com/tenebris-collective/yt-customizer
    If you like it, you can support the work with a donation. A small reminder appears rarely (first after about 100 hours of use, then at most twice a year) and can be switched off for good in the settings.

    YT Customizer is an independent project. It is not affiliated with, endorsed by or sponsored by YouTube or Google.

**Categories:** Photos, Music & Videos (and Appearance, if a second one is allowed)

**Support email**

    tenebris.collective@gmail.com

**Support website / Homepage**

    https://yt-customizer.pages.dev

**License:** GNU General Public License v3.0

**This add-on has a privacy policy:** yes. Text:

    YT Customizer collects no data. It has no analytics, no tracking and no account, and it sends nothing to the developer or to any third party. One option, off by default, fills up quiet subscription groups by reading the public video lists of those channels from YouTube, without the user's sign-in.

    Your settings, presets and block lists are stored in your browser with the browser's own storage. If you use your browser's sync, the browser copies the settings between your devices; the block lists stay on the device.

    The extension runs only on youtube.com pages. Donations are handled by Ko-fi on its own website, under Ko-fi's own privacy policy.

**Is it experimental?** No. **Does it need payment?** No.

**Notes to reviewer**

    Plain JavaScript, no build step, no minifier, no third-party libraries, no remote code. The package is the source; the same files are public at https://github.com/tenebris-collective/yt-customizer (folder extension-dev; tools/package.mjs only adds the gecko settings to the manifest and makes the zip).

    The extension collects no data. It makes no network requests of its own, with one exception: the option "Fill up quiet groups" (off by default) reads YouTube's public channel feeds (https://www.youtube.com/feeds/videos.xml) with credentials omitted. Permission: "storage" only. Content scripts run on www.youtube.com and m.youtube.com; some run in the MAIN world because they read YouTube's own page components (for example to set videos per row). They talk to the isolated scripts only through data attributes and events, and values coming from the page are cleaned before they are stored.

    No account is needed to test: open youtube.com signed out, click the toolbar icon (or the gear in the top bar on Android) and change "Videos per row" or switch off "Shorts".

    Donation reminder: a small notice after about 100 hours of counted use and then at most twice a year, and a small picture in the top bar for one minute every 10 hours of use. Both link to https://ko-fi.com/ytcostumizer and both can be switched off in the settings ("Remind me now and then"). The use time is counted on the device only.

**Screenshots:** optional. They can be added later.

## Chrome Web Store

Dashboard: https://chrome.google.com/webstore/devconsole (sign in with the apps' Google
account, one-time registration fee).

**File to upload:** `dist\yt-customizer-0.1.0-chromium.zip`

### Store listing tab

- **Description:** the plain-text description from the Firefox part above (the one with
  the • bullets). This store shows no bold or lists, so paste it as it is.
- **Category:** Functionality & UI
- **Language:** English
- **Store icon:** `extension-dev\icons\icon-128.png`
- **Screenshots** (1280×800): the four files in `store\screenshots\`, in their numbered order.
- **Small promo tile** (440×280): `store\promo-440x280.png`
- **Marquee promo tile:** leave empty.
- **Official URL:** None
- **Homepage URL:** https://yt-customizer.pages.dev
- **Support URL:** https://github.com/tenebris-collective/yt-customizer/issues
- **Mature content:** No

(The name and the one-line summary come from the package and cannot be typed here.)

### Privacy tab

**Single purpose**

    YT Customizer changes the layout and look of YouTube pages for the user: how many videos fit in a row, which parts of the page are shown, and the player's default settings.

**Justification for "storage"**

    Saves the user's own settings, presets and block lists in the browser so they are still there the next time YouTube is opened.

**Justification for host permission** (youtube.com)

    The extension's content scripts run only on www.youtube.com and m.youtube.com, where they change the page's layout and hide the parts the user switched off. It runs on no other site.

**Are you using remote code?** No, I am not using remote code.

**Data usage:** tick none of the data boxes. Tick all three statements at the bottom
(no selling of data, no use for unrelated purposes, no use for creditworthiness).

**Privacy policy URL**

    https://yt-customizer.pages.dev/#privacy

### Distribution tab

- **Payments:** Free of charge
- **Visibility:** Public
- **Regions:** All regions

### Account tab (before the first submission)

- **Publisher name:** Tenebris Collective
- **Contact email:** tenebris.collective@gmail.com (Google sends a mail to verify it)
- **Trader / non-trader:** Google asks this because of an EU law. A "trader" is someone
  acting as a business; Google then shows that business's address and phone number on the
  store page. A hobby project with voluntary donations is normally declared as
  **non-trader**, but the declaration is yours to make.
