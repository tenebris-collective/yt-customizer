// Settings shared by the popup and the content script.
// One object is stored under the key "settings"; anything missing or invalid falls back to the default.
// The lists that can grow long (blocked channels and words, the speed kept for a channel)
// are stored apart from it, under the key "lists" and on this computer only: the browser
// allows a synced item no more than 8 KB.
(() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;

  // The kinds of page that have a video grid. 0 means "let YouTube choose".
  // (Search results are a list as YouTube makes them; a number turns them into a grid.)
  const PAGES = ['home', 'subscriptions', 'channel', 'search'];
  const PER_ROW_MAX = 12;

  // The buttons of the tidy side panel's top block, in the order YouTube has them.
  // page-guide.js recognises each one in YouTube's data and uses the same ids.
  // "Sub Shorts" is not YouTube's: it opens YouTube's grid page of the newest Shorts from
  // the user's subscriptions, while "Shorts" stays the player with the recommended feed.
  const SIDEBAR_BUTTONS = [
    { id: 'home', label: 'Home' },
    { id: 'shorts', label: 'Shorts' },
    { id: 'shortsSubs', label: 'Sub Shorts', hint: 'A button YouTube does not have: the newest Shorts of your subscriptions as a grid to pick from.' },
    { id: 'subscriptions', label: 'Subscriptions' },
    { id: 'yourChannel', label: 'Your channel' },
    { id: 'history', label: 'History' },
    { id: 'playlists', label: 'Playlists' },
    { id: 'watchLater', label: 'Watch Later' },
    { id: 'liked', label: 'Liked videos' },
    { id: 'yourVideos', label: 'Your videos' },
    { id: 'downloads', label: 'Downloads' },
  ];
  // In sidebar.hide beside the buttons' ids: the block of subscribed channels under them.
  const SIDEBAR_CHANNELS = 'channels';

  // Parts of YouTube that can be switched off one by one. `area` is the list in the popup
  // that has the switch. The style rules that take each part away are in content.js; for
  // YouTube's mobile site they are in m-feeds.js and m-watch.js. `phone: false` marks a
  // part the mobile site does not have, `desktop: false` one only the mobile site has;
  // phoneLabel and phoneHint are the words for the settings page on a phone, where they
  // differ.
  const PARTS = [
    { id: 'homeFeed', area: 'home', label: 'Videos', hint: 'Switch off for an empty Home page: only the search bar and the side panel stay. Ads are not touched.', phoneHint: 'Switch off for an empty Home page: only the top and bottom bars stay. Ads are not touched.' },
    { id: 'homeShorts', area: 'home', label: 'Shorts' },
    { id: 'homeShelves', area: 'home', label: 'Other shelves', hint: 'Rows with a title, like “Breaking news”.', phoneHint: 'Rows with a title, like “Breaking news”, and posts.' },
    { id: 'subsShorts', area: 'subs', label: 'Shorts' },
    { id: 'subsRelevant', area: 'subs', label: '“Most relevant”' },
    { id: 'subsLive', area: 'subs', label: 'Live streams' },
    { id: 'subsUpcoming', area: 'subs', label: 'Upcoming videos', hint: 'Premieres and live streams that have not started yet.' },
    { id: 'subsMembers', area: 'subs', label: 'Members-only' },
    { id: 'searchShorts', area: 'other', label: 'Shorts in search' },
    { id: 'channelShorts', area: 'other', label: 'Shorts on channels', hint: 'On a channel’s page: its shelves of Shorts and its “Shorts” tab.' },
    { id: 'hoverLabels', area: 'previews', label: '“Paid promotion” labels on previews', phone: false },
    { id: 'related', area: 'video', label: 'Recommendations beside the video', phoneLabel: 'Recommendations under the video' },
    { id: 'comments', area: 'video', label: 'Comments' },
    { id: 'endScreen', area: 'video', label: 'Suggestions when a video ends' },
    { id: 'watchGames', area: 'video', label: 'Games under the video', hint: 'YouTube’s “Watch and play” shelf of small games. It shows only now and then.', desktop: false },
    { id: 'liveChat', area: 'video', label: 'Live chat', phone: false },
    { id: 'openApp', area: 'top', label: '“Open App” button', hint: 'YouTube’s button in the top bar of a video’s page that sends you to its own app.', desktop: false },
    { id: 'topVoice', area: 'top', label: 'Voice search button', hint: 'The microphone beside the search box.', phone: false },
    { id: 'topCreate', area: 'top', label: '“Create” button', phone: false },
    { id: 'topBell', area: 'top', label: 'Notifications bell', phone: false },
    { id: 'topAccount', area: 'top', label: 'Account picture', hint: 'Its menu has “Sign out”, “Switch account” and YouTube’s own settings. Switch it back on when you need them.', phone: false },
    { id: 'notifCount', area: 'top', label: 'Number on the bell', hint: 'The count of new notifications, on the bell and in the tab’s title.', phoneHint: 'The count of new notifications on the bell.' },
  ];

  // ---- the phone ----
  // YouTube's mobile site (m.youtube.com), as the app and the browsers of a phone show it.
  // It has no side panel; it has a bar of buttons at the bottom. The first four are
  // YouTube's own (Subscriptions only for a signed-in user); the others are pages YouTube
  // keeps under "You", and "Sub Shorts" is the same extra page as in the side panel.
  const BAR_BUTTONS = [
    { id: 'home', label: 'Home' },
    { id: 'shorts', label: 'Shorts' },
    { id: 'shortsSubs', label: 'Sub Shorts', hint: 'A button YouTube does not have: the newest Shorts of your subscriptions as a grid to pick from.' },
    { id: 'subscriptions', label: 'Subscriptions' },
    { id: 'you', label: 'You' },
    { id: 'history', label: 'History' },
    { id: 'playlists', label: 'Playlists' },
    { id: 'watchLater', label: 'Watch Later' },
    { id: 'liked', label: 'Liked videos' },
  ];
  const BAR_DEFAULT = ['home', 'shorts', 'subscriptions', 'you'];
  const PHONE_PER_ROW_MAX = 4;
  // The phone's pages that can have a number in a row: the four above, and the grid of the
  // "Sub Shorts" page (the newest Shorts of the subscriptions).
  const PHONE_PAGES = [...PAGES, 'shortsSubs'];
  const START_PAGES = ['home', 'subscriptions'];

  // ---- presets ----
  // A preset is all the settings as the user had them at one moment, kept under a small
  // round button with a letter, a colour and a name. The buttons show in YouTube's top
  // bar; one click puts every setting the way it was saved, a second click on the same
  // button goes back. The saved settings themselves are
  // stored apart, one item for each preset ("preset0", "preset1", ...): together they
  // would be more than the 8 KB the browser allows a synced item.
  const PRESET_MAX = 6;
  // The colours a button can have. `ink` is the colour of the letter on it.
  const PRESET_COLORS = [
    { id: 'red', value: '#e5484d', ink: '#fff' },
    { id: 'orange', value: '#f76b15', ink: '#fff' },
    { id: 'yellow', value: '#ffc53d', ink: '#21201c' },
    { id: 'green', value: '#30a46c', ink: '#fff' },
    { id: 'teal', value: '#0e9ab0', ink: '#fff' },
    { id: 'blue', value: '#3e63dd', ink: '#fff' },
    { id: 'purple', value: '#8e4ec6', ink: '#fff' },
    { id: 'gray', value: '#7c7f87', ink: '#fff' },
  ];
  const PRESET_NAME_MAX = 24;
  // The ready-made setups. They are what the first presets hold until the user saves
  // something else there: the two modes the maker of this extension uses, "Focus" and
  // "Normal". Like a saved preset, a ready-made one sets every setting; only the phone's
  // own (bottom bar, numbers per row, start page) stay as they are, since these setups
  // were made on a PC and say nothing about a phone. Previews are YouTube's own setting:
  // left alone, but put back on if they were switched off from here. `what` says what
  // the setup does, for the settings page.
  const READY_BASE = {
    perRow: { home: 7, subscriptions: 7, channel: 7, search: 7 },
    channels: { grid: true, perRow: 12 },
    logoToSubs: false,
    markSearch: true,
    watched: { mode: 'dim', from: 80 },
    calm: { titles: true, thumbs: true, thumbsSubs: false },
    player: { speed: 0, perChannel: true, quality: 0, theater: true, noAutoplay: true, noPause: true },
  };
  const readySetup = (hide, sidebarHide) => (s) => ({
    ...READY_BASE,
    hide,
    sidebar: { on: true, hide: sidebarHide, fill: true, footer: false },
    previews: s.previews === false ? true : s.previews,
    phone: s.phone,
    start: s.start,
    presets: s.presets,
    groups: s.groups,
  });
  const PRESET_READY = [
    {
      id: 'focus',
      letter: 'F',
      name: 'Focus',
      color: 'gray',
      what: 'Like “Normal”, and without Shorts, “Most relevant” and upcoming videos in Subscriptions, recommendations beside or after a video, and comments.',
      whatPhone: 'Like “Normal”, and without Shorts, “Most relevant” and upcoming videos in Subscriptions, recommendations under or after a video, and comments.',
      apply: readySetup(
        ['homeShorts', 'homeShelves', 'subsShorts', 'subsRelevant', 'subsUpcoming', 'searchShorts', 'hoverLabels', 'related', 'comments', 'endScreen', 'watchGames', 'notifCount'],
        ['home', 'shorts', 'shortsSubs', 'yourChannel', 'playlists', 'liked', 'yourVideos', 'downloads', 'channels'],
      ),
    },
    {
      id: 'normal',
      letter: 'N',
      name: 'Normal',
      color: 'blue',
      what: 'A tidy YouTube with everything still there: the short side panel, 7 videos in a row, real frames as pictures, titles in normal case, watched videos dimmed, theater mode, no autoplay, no number on the bell.',
      whatPhone: 'A tidy YouTube with everything still there: real frames as pictures, titles in normal case, watched videos dimmed, no autoplay, no games shelf under a video, no number on the bell.',
      apply: readySetup(
        ['hoverLabels', 'endScreen', 'watchGames', 'notifCount'],
        ['home', 'yourChannel', 'playlists', 'liked', 'yourVideos', 'downloads', 'channels'],
      ),
    },
  ];
  // How each preset's button looks at the start: the ready-made ones first, then A, B, ...
  const PRESET_START = [
    ...PRESET_READY.map(({ letter, color, name }) => ({ letter, color, name })),
    ...[['A', 'green'], ['B', 'orange'], ['C', 'purple'], ['D', 'teal']].map(([letter, color]) => ({ letter, color, name: '' })),
  ];
  const presetDefaults = () => ({ on: true, count: 3, list: PRESET_START.map((look) => ({ ...look })) });
  const readyOf = (kept) => (kept && typeof kept.ready === 'string' ? PRESET_READY.find((r) => r.id === kept.ready) || null : null);

  // What to do with videos that were watched already (Home and Subscriptions).
  const WATCHED_MODES = ['show', 'dim', 'hide'];
  // Speeds and picture heights YouTube's player has. 0 means "leave it to YouTube".
  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const QUALITIES = [144, 240, 360, 480, 720, 1080, 1440, 2160, 4320];

  // sidebar.on: the tidy side panel is switched on. sidebar.hide: ids of buttons not to show
  // (and SIDEBAR_CHANNELS, if the list of channels is not to show).
  // sidebar.footer: YouTube's small print under the panel (About, Copyright, Terms...) stays.
  // start: the page that shows when YouTube is opened on a PC ("home" or "subscriptions").
  // sidebar.fill: the list shows as many channels as fit the window's height, and no more,
  // so the panel has nothing to scroll (YouTube shows 7).
  // hide: ids of the PARTS that are switched off.
  // channels.grid: the "All subscriptions" page shows its channels as a grid of cards.
  // channels.perRow: how many cards in a row; 0 means as many as fit.
  // logoToSubs: the YouTube logo opens the Subscriptions page instead of Home.
  // markSearch: on a page of search results, ads and the shelves YouTube adds between the
  // results get a red bracket. (Marked only, never hidden.)
  // watched.mode: videos already watched are shown, dimmed or hidden on Home and
  // Subscriptions. watched.from: how much of a video must have been watched, in percent.
  // previews: the small player that starts when the pointer rests on a video. null leaves
  // YouTube's own setting as it is; true and false set it (it is YouTube's setting that changes).
  // calm.titles: titles written in capitals are shown in normal case.
  // calm.thumbs: a video's picture is replaced by a frame from the video itself, on every
  // page but Subscriptions. calm.thumbsSubs: the same on the Subscriptions page, where the
  // videos are from channels the user chose.
  // player.speed: the speed every video starts with. player.perChannel: a speed chosen
  // while watching is kept for that channel. player.quality: the picture height to ask for.
  // player.theater: videos open in the wide "theater" view. player.noAutoplay: the next
  // video does not start by itself. player.noPause: no "Continue watching?" pause.
  // phone.*: for YouTube's mobile site only. phone.perRow: videos in a row on each kind of
  // page, 0 for YouTube's own layout. phone.bar.on: the bottom bar shows the buttons listed
  // in phone.bar.show (ids of BAR_BUTTONS) and no others. phone.start: the page the app
  // opens with. phone.gear: a button in YouTube's top bar that opens these settings.
  // phone.keepPlace: Back from a video returns to the place in the feed where the video
  // was opened (YouTube's mobile site starts such a page from the top again).
  // presets.on: the buttons of the saved presets show in YouTube's top bar. presets.count:
  // how many presets there are (1 to PRESET_MAX). presets.list: the letter, the colour
  // (an id of PRESET_COLORS) and the name of each. A button shows for the ready-made
  // presets and for those the user saved settings in; an empty one has none.
  // groups.on: the subscription groups (the groups themselves are stored apart, see
  // cleanGroups). groups.panel: they are listed in YouTube's side panel, where a click opens
  // the videos of a group (nothing shows there while groups.on is off). groups.feeds: a group with few videos on
  // YouTube's page is filled up from its channels' public feeds. These are the only requests
  // the extension makes itself, so it is off until the user wants it. Like the start page it is one choice for all modes: no preset changes it.
  const DEFAULTS = {
    perRow: { home: 0, subscriptions: 0, channel: 0, search: 0 },
    sidebar: { on: false, hide: [], fill: true, footer: false },
    hide: [],
    start: 'home',
    channels: { grid: false, perRow: 0 },
    logoToSubs: false,
    markSearch: false,
    watched: { mode: 'show', from: 80 },
    previews: null,
    calm: { titles: false, thumbs: false, thumbsSubs: false },
    player: { speed: 0, perChannel: false, quality: 0, theater: false, noAutoplay: false, noPause: false },
    phone: { perRow: { home: 0, subscriptions: 0, channel: 0, search: 0, shortsSubs: 0 }, bar: { on: false, show: [...BAR_DEFAULT] }, start: 'home', gear: true, keepPlace: true },
    presets: presetDefaults(),
    groups: { on: false, panel: true, feeds: false },
  };

  const object = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

  function clean(raw) {
    const from = object(raw);
    const out = {
      perRow: { ...DEFAULTS.perRow },
      sidebar: { on: false, hide: [], fill: true, footer: false },
      hide: [],
      start: START_PAGES.includes(from.start) ? from.start : 'home',
      channels: { ...DEFAULTS.channels },
      logoToSubs: from.logoToSubs === true,
      markSearch: from.markSearch === true,
      watched: { ...DEFAULTS.watched },
      previews: typeof from.previews === 'boolean' ? from.previews : null,
      calm: { titles: object(from.calm).titles === true, thumbs: object(from.calm).thumbs === true, thumbsSubs: object(from.calm).thumbsSubs === true },
      player: { ...DEFAULTS.player },
      phone: { perRow: { ...DEFAULTS.phone.perRow }, bar: { on: false, show: [...BAR_DEFAULT] }, start: 'home', gear: true, keepPlace: true },
      presets: presetDefaults(),
      groups: { on: object(from.groups).on === true, panel: object(from.groups).panel !== false, feeds: object(from.groups).feeds === true },
    };

    const off = Array.isArray(from.hide) ? from.hide : [];
    out.hide = PARTS.map((p) => p.id).filter((id) => off.includes(id));

    const channels = object(from.channels);
    out.channels.grid = channels.grid === true;
    const perRow = Number(channels.perRow);
    if (Number.isInteger(perRow) && perRow >= 0 && perRow <= PER_ROW_MAX) out.channels.perRow = perRow;

    const given = object(from.perRow);
    for (const page of PAGES) {
      const n = Number(given[page]);
      if (Number.isInteger(n) && n >= 0 && n <= PER_ROW_MAX) out.perRow[page] = n;
    }

    const side = object(from.sidebar);
    out.sidebar.on = side.on === true;
    const hide = Array.isArray(side.hide) ? side.hide : [];
    out.sidebar.hide = [...SIDEBAR_BUTTONS.map((b) => b.id), SIDEBAR_CHANNELS].filter((id) => hide.includes(id));
    out.sidebar.fill = side.fill !== false;
    out.sidebar.footer = side.footer === true;

    const watched = object(from.watched);
    if (WATCHED_MODES.includes(watched.mode)) out.watched.mode = watched.mode;
    const part = Number(watched.from);
    if (Number.isInteger(part) && part >= 10 && part <= 100) out.watched.from = part;

    const player = object(from.player);
    if (SPEEDS.includes(player.speed)) out.player.speed = player.speed;
    if (QUALITIES.includes(player.quality)) out.player.quality = player.quality;
    for (const key of ['perChannel', 'theater', 'noAutoplay', 'noPause']) out.player[key] = player[key] === true;

    const phone = object(from.phone);
    const rows = object(phone.perRow);
    for (const page of PHONE_PAGES) {
      const n = Number(rows[page]);
      if (Number.isInteger(n) && n >= 0 && n <= PHONE_PER_ROW_MAX) out.phone.perRow[page] = n;
    }
    const bar = object(phone.bar);
    out.phone.bar.on = bar.on === true;
    if (Array.isArray(bar.show)) out.phone.bar.show = BAR_BUTTONS.map((b) => b.id).filter((id) => bar.show.includes(id));
    if (START_PAGES.includes(phone.start)) out.phone.start = phone.start;
    out.phone.gear = phone.gear !== false;
    out.phone.keepPlace = phone.keepPlace !== false;

    const presets = object(from.presets);
    out.presets.on = presets.on !== false;
    const count = Number(presets.count);
    if (Number.isInteger(count) && count >= 1 && count <= PRESET_MAX) out.presets.count = count;
    const given2 = Array.isArray(presets.list) ? presets.list : [];
    out.presets.list = out.presets.list.map((start, i) => {
      const one = object(given2[i]);
      // one sign: a letter, a digit, or a picture sign made of several code points
      const letter = typeof one.letter === 'string' ? (Array.from(one.letter.trim())[0] || '') : '';
      // A list stored before presets had names has letters and no names: its presets
      // stay without one, they are not called "Focus mode" all of a sudden.
      const name = typeof one.name === 'string' ? one.name.replace(/\s+/g, ' ').trim().slice(0, PRESET_NAME_MAX).trim() : (letter ? '' : start.name);
      return {
        letter: letter || start.letter,
        color: PRESET_COLORS.some((c) => c.id === one.color) ? one.color : start.color,
        name,
      };
    });
    return out;
  }

  // The settings a preset keeps: all of them but the presets' own (their number, letters
  // and colours are not part of what a preset sets) the page YouTube opens on and
  // the subscription groups, which are one choice for all modes.
  function presetOf(settings) {
    const { presets, start, groups, ...rest } = clean(settings);
    return rest;
  }

  // What a preset holds is one of three: null (empty), { ready: id } (a ready-made setup,
  // see PRESET_READY) or the settings that were saved in it.

  // The settings with a preset put in. Previews are YouTube's own setting: a saved preset
  // that leaves it alone (null) puts it back on if it was switched off from here, as
  // "Reset all" does.
  function withPreset(settings, saved) {
    const ready = readyOf(saved);
    if (ready) return clean(ready.apply(clean(settings)));
    const next = clean({ ...saved, presets: settings.presets, start: settings.start, groups: settings.groups });
    if (next.previews === null && settings.previews === false) next.previews = true;
    return next;
  }

  // Are the settings those of this preset?
  function isPreset(settings, saved) {
    if (!saved) return false;
    const now = presetOf(settings);
    if (readyOf(saved)) return JSON.stringify(now) === JSON.stringify(presetOf(withPreset(settings, saved)));
    if (saved.ready) return false; // a ready-made setup this version does not know
    const kept = presetOf(saved);
    if (kept.previews === null) now.previews = null; // (see withPreset)
    return JSON.stringify(now) === JSON.stringify(kept);
  }

  // One press on the button of preset i. A press on a preset that is not in use puts it
  // in, and remembers how the settings were (`back`). A press on the one in use goes
  // back to that, so a button works like a switch; where nothing is remembered for it,
  // the press does nothing. Returns { settings, back } to store, or null for "nothing".
  function pressPreset(settings, saved, i, back) {
    if (!saved || (saved.ready && !readyOf(saved))) return null;
    if (isPreset(settings, saved)) {
      if (!back || back.i !== i || !back.settings || typeof back.settings !== 'object') return null;
      return { settings: withPreset(settings, presetOf(back.settings)), back: null };
    }
    return { settings: withPreset(settings, saved), back: { i, settings: presetOf(settings) } };
  }

  // ---- the lists ----
  // channels: blocked channels, each { id, handle, name } with at least one of the three
  // (id "UC...", handle "@name" in small letters, name as YouTube shows it).
  // words: blocked words; a video with one of them in its title is not shown.
  // speeds: channel id -> the speed last chosen for a video of that channel.
  const LIST_MAX = { channels: 1000, words: 500, speeds: 1000 };
  const text = (x, max) => (typeof x === 'string' ? x.trim().slice(0, max) : '');

  function cleanLists(raw) {
    const from = object(raw);
    const out = { channels: [], words: [], speeds: {} };
    const seen = new Set();
    for (const c of Array.isArray(from.channels) ? from.channels : []) {
      const entry = { id: text(object(c).id, 40), handle: text(object(c).handle, 60).toLowerCase(), name: text(object(c).name, 120) };
      if (!/^UC[\w-]{10,}$/.test(entry.id)) entry.id = '';
      if (!/^@[^\s/]+$/.test(entry.handle)) entry.handle = '';
      const key = entry.id || entry.handle || entry.name.toLowerCase();
      if (!key || seen.has(key) || out.channels.length >= LIST_MAX.channels) continue;
      seen.add(key);
      out.channels.push(entry);
    }
    for (const w of Array.isArray(from.words) ? from.words : []) {
      const word = text(w, 80).toLowerCase();
      if (word && !out.words.includes(word) && out.words.length < LIST_MAX.words) out.words.push(word);
    }
    for (const [id, speed] of Object.entries(object(from.speeds)).slice(-LIST_MAX.speeds)) {
      if (/^UC[\w-]{10,}$/.test(id) && SPEEDS.includes(speed)) out.speeds[id] = speed;
    }
    return out;
  }

  // ---- subscription groups ----
  // Made by the user on the "All subscriptions" page: each group has a name and the channels
  // that were ticked for it. A channel can be in several groups. Stored under the key
  // "groups", on this computer only (they can be longer than a synced item may be), and in
  // the backup file. Shape: { v: 1, list: [{ id, name, channels: [{ id, handle, name }] }] }.
  // group.id: made once ("g" and eight signs), never shown, never changed.
  // channel.id: "UC...", always there, the only thing channels are matched by; handle and
  // name are only for showing.
  const GROUPS_MAX = 50;
  const GROUP_CHANNELS_MAX = 2000;
  const GROUP_NAME_MAX = 40;
  const CHANNEL_ID = /^UC[\w-]{10,38}$/;
  const newGroupId = () => `g${Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join('')}`;
  const groupName = (x) => (typeof x === 'string' ? Array.from(x.replace(/\s+/g, ' ').trim()).slice(0, GROUP_NAME_MAX).join('').trim() : '');

  function cleanGroups(raw) {
    const out = { v: 1, list: [] };
    const ids = new Set();
    const given = object(raw).list;
    for (const g of Array.isArray(given) ? given : []) {
      const name = groupName(object(g).name);
      if (!name || out.list.length >= GROUPS_MAX) continue;
      const id = /^g[a-z0-9]{8}$/.test(g.id) && !ids.has(g.id) ? g.id : newGroupId();
      ids.add(id);
      const channels = [];
      const seen = new Set();
      for (const c of Array.isArray(g.channels) ? g.channels : []) {
        const one = object(c);
        if (typeof one.id !== 'string' || !CHANNEL_ID.test(one.id) || seen.has(one.id) || channels.length >= GROUP_CHANNELS_MAX) continue;
        seen.add(one.id);
        const handle = text(one.handle, 60).toLowerCase();
        channels.push({ id: one.id, handle: /^@[^\s/]+$/.test(handle) ? handle : '', name: text(one.name, 120) });
      }
      out.list.push({ id, name, channels });
    }
    return out;
  }

  // What the user typed to block a channel: an address of its page, a handle or a name.
  function channelFrom(typed) {
    const t = text(typed, 200);
    if (!t) return null;
    const id = t.match(/(?:^|\/channel\/)(UC[\w-]{10,})/);
    if (id) return { id: id[1], handle: '', name: '' };
    const handle = t.match(/(?:^|youtube\.com\/)(@[^\s/?#]+)/i);
    if (handle) {
      let h = handle[1];
      try { h = decodeURIComponent(h); } catch { /* keep it as typed */ }
      return { id: '', handle: h.toLowerCase(), name: '' };
    }
    if (/^https?:\/\//i.test(t)) return null;
    return { id: '', handle: '', name: t };
  }

  // Synced storage follows the user between their browsers; fall back to local where it is missing.
  const area = () => api.storage.sync ?? api.storage.local;

  async function load() {
    try {
      const got = await area().get('settings');
      return clean(got.settings);
    } catch {
      return clean(null);
    }
  }

  async function loadLists() {
    try {
      const got = await api.storage.local.get('lists');
      return cleanLists(got.lists);
    } catch {
      return cleanLists(null);
    }
  }

  async function loadGroups() {
    const got = await api.storage.local.get('groups'); // (an error goes to the caller: writing over groups that could not be read would lose them)
    return cleanGroups(got.groups);
  }

  // Every change of the groups goes through here: it reads what is stored now, changes that
  // and writes it, one change after the other, so two open pages do not undo each other's.
  // fn gets the groups and gives back the changed ones (or null for "no change").
  let groupsQueue = Promise.resolve();
  function changeGroups(fn) {
    const next = groupsQueue.then(async () => {
      const now = await loadGroups();
      const changed = fn(structuredClone(now));
      if (!changed) return now;
      const groups = cleanGroups(changed);
      await api.storage.local.set({ groups });
      return groups;
    });
    groupsQueue = next.catch(() => {});
    return next;
  }

  function onGroupsChange(fn) {
    api.storage.onChanged.addListener((changes, where) => {
      if (changes.groups && where === 'local') fn(cleanGroups(changes.groups.newValue));
    });
  }

  // Writes go out one at a time; while one is under way only the newest value waits.
  // A write the browser refuses (synced storage takes only so many a minute) is not lost:
  // the value is tried again a few times, unless a newer one has come in the meantime.
  const WRITE_AGAIN_MS = 5000;
  const WRITE_TRIES = 6;
  function writer(store, key, tidy) {
    let writing = false;
    let waiting = null;
    let failed = 0;
    let again = 0;
    async function run() {
      if (writing) return;
      writing = true;
      clearTimeout(again);
      try {
        while (waiting) {
          const next = waiting;
          waiting = null;
          try {
            await store().set({ [key]: next });
            failed = 0;
          } catch (error) {
            failed += 1;
            if (!waiting) waiting = next;
            if (failed < WRITE_TRIES) {
              again = setTimeout(run, WRITE_AGAIN_MS);
            } else {
              waiting = null;
              failed = 0;
              console.error(`YT Customizer: "${key}" could not be saved`, error);
            }
            return;
          }
        }
      } finally {
        writing = false;
      }
    }
    return (value) => {
      waiting = tidy(value);
      return run();
    };
  }

  const save = writer(area, 'settings', clean);

  const presetKeys = Array.from({ length: PRESET_MAX }, (_, i) => `preset${i}`);

  const BACK_KEY = 'presetBack'; // how the settings were before the last press on a preset
  const readyAt = (i) => (PRESET_READY[i] ? { ready: PRESET_READY[i].id } : null);

  // What each preset holds: PRESET_MAX entries (see withPreset for the three kinds).
  // Stored is only what the user did: saved settings, or { empty: true } for a ready-made
  // preset that was emptied. With nothing stored, a preset is its ready-made setup, or
  // empty where there is none.
  async function loadPresets() {
    try {
      const got = await area().get(presetKeys);
      return presetKeys.map((key, i) => {
        const one = got[key];
        if (!one || typeof one !== 'object') return readyAt(i);
        return one.empty === true ? null : presetOf(one);
      });
    } catch {
      return presetKeys.map((_, i) => readyAt(i));
    }
  }

  // Put this in preset i: settings to save, null to empty it, or { ready: id } to have
  // its ready-made setup back. What was remembered for "go back" no longer fits then.
  async function savePreset(i, kept) {
    if (!presetKeys[i]) return;
    const key = presetKeys[i];
    if (kept && kept.ready) await area().remove([key, BACK_KEY]);
    else if (kept) await Promise.all([area().set({ [key]: presetOf(kept) }), area().remove(BACK_KEY)]);
    else if (PRESET_READY[i]) await Promise.all([area().set({ [key]: { empty: true } }), area().remove(BACK_KEY)]);
    else await area().remove([key, BACK_KEY]);
  }

  async function loadPresetBack() {
    try {
      const { [BACK_KEY]: back } = await area().get(BACK_KEY);
      return back && typeof back === 'object' ? back : null;
    } catch {
      return null;
    }
  }

  async function savePresetBack(back) {
    try {
      if (back) await area().set({ [BACK_KEY]: back });
      else await area().remove(BACK_KEY);
    } catch {
      // then a second press does nothing
    }
  }

  function onPresetsChange(fn) {
    api.storage.onChanged.addListener((changes) => {
      if (presetKeys.some((key) => changes[key])) loadPresets().then(fn);
    });
  }
  const saveLists = writer(() => api.storage.local, 'lists', cleanLists);

  // ---- asking for support ----
  // The extension is free: no ads, no paid part, nothing collected. People who like it
  // can support it at SUPPORT_URL, once or monthly. Two things on YouTube say so
  // (support.js):
  //  - a notice, very rarely: the first time after SUPPORT_FIRST_MIN minutes with YouTube
  //    showing (100 hours), then at most twice a year. How long until the next one is
  //    drawn anew each time, between the two numbers of SUPPORT_GAP_DAYS, so that it does
  //    not come to everybody on the same day;
  //  - a small picture in the top bar, beside the preset buttons: one of SUPPORT_EMOTES,
  //    drawn each time, for a minute after every SUPPORT_EMOTE_EVERY_MIN minutes of use
  //    (10 hours). A click on it opens SUPPORT_URL.
  // "Don't ask again" in the notice, or the switch in the settings page, ends both.
  // The minutes are counted on this device only (storage.local) and go nowhere.
  // While SUPPORT_URL is empty there is no notice, no picture, no link and no counting.
  //
  // SUPPORT_TEST is for trying it out, never for a copy other people get: the notice
  // shows on every page that is loaded and the picture stays in the bar all the time.
  const SUPPORT_URL = 'https://ko-fi.com/ytcostumizer';
  const SUPPORT_TEST = false;
  const SUPPORT_FIRST_MIN = 6000;
  const SUPPORT_GAP_DAYS = [183, 300];
  const SUPPORT_EMOTE_EVERY_MIN = 600;
  const SUPPORT_EMOTE_MS = 60000;
  // The pictures (emotes\ in the extension), with their size in the file.
  const SUPPORT_EMOTES = [
    { file: 'emotes/e1.webp', w: 64, h: 64 },
    { file: 'emotes/e2.webp', w: 66, h: 64 },
    { file: 'emotes/e3.webp', w: 64, h: 64 },
    { file: 'emotes/e4.webp', w: 88, h: 64 },
    { file: 'emotes/e5.webp', w: 72, h: 64 },
  ];
  const SUPPORT_KEY = 'support';
  const DAY = 24 * 3600 * 1000;
  const drawEmote = () => Math.floor(Math.random() * SUPPORT_EMOTES.length);
  const supportEmoteUrl = (i) => api.runtime.getURL(SUPPORT_EMOTES[i].file);

  // { minutes: counted so far, tick: when the last one was counted,
  //   asked: when the notice last showed (0: never), next: from when it may show again,
  //   never: the user does not want to be reminded,
  //   emote: { until, which }: the picture that shows now, and until when (or null) }
  function cleanSupport(value) {
    const got = object(value);
    const number = (x) => (Number.isFinite(x) && x > 0 ? x : 0);
    const emote = object(got.emote);
    return {
      minutes: Math.floor(number(got.minutes)),
      tick: number(got.tick),
      asked: number(got.asked),
      next: number(got.next),
      never: got.never === true,
      emote: number(emote.until) && Number.isInteger(emote.which) && SUPPORT_EMOTES[emote.which]
        ? { until: emote.until, which: emote.which } : null,
    };
  }

  async function loadSupport() {
    try {
      return cleanSupport((await api.storage.local.get(SUPPORT_KEY))[SUPPORT_KEY]);
    } catch {
      return cleanSupport(null); // counted from nothing, then
    }
  }

  async function changeSupport(fn) {
    const state = await loadSupport();
    const next = fn(state) || state;
    try {
      await api.storage.local.set({ [SUPPORT_KEY]: next });
    } catch {
      // not kept
    }
    return next;
  }

  function onSupportChange(fn) {
    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[SUPPORT_KEY]) fn(cleanSupport(changes[SUPPORT_KEY].newValue));
    });
  }

  // A page that is showing calls this once a minute. However many pages are open, a
  // minute is counted once. Every full 10 hours the picture is put up for a minute.
  const supportMinute = () => changeSupport((s) => {
    const now = Date.now();
    if (now - s.tick < 55000) return s;
    const next = { ...s, minutes: s.minutes + 1, tick: now };
    if (!s.never && next.minutes % SUPPORT_EMOTE_EVERY_MIN === 0) next.emote = { until: now + SUPPORT_EMOTE_MS, which: drawEmote() };
    return next;
  });
  const supportDue = (s, now = Date.now()) => !!SUPPORT_URL && (SUPPORT_TEST
    || (!s.never && s.minutes >= SUPPORT_FIRST_MIN && now >= s.next));
  // The picture that shows now: its number in SUPPORT_EMOTES, or -1.
  const supportEmote = (s, now = Date.now()) => {
    if (!SUPPORT_URL) return -1;
    if (SUPPORT_TEST) return testEmote;
    return !s.never && s.emote && now < s.emote.until ? s.emote.which : -1;
  };
  const testEmote = drawEmote(); // in the test: one for each page that is loaded
  const supportAsked = () => changeSupport((s) => {
    const now = Date.now();
    const [least, most] = SUPPORT_GAP_DAYS;
    return { ...s, asked: now, next: now + Math.round((least + Math.random() * (most - least)) * DAY) };
  });
  const supportNever = (never = true) => changeSupport((s) => ({ ...s, never, emote: never ? null : s.emote }));

  function onChange(fn) {
    api.storage.onChanged.addListener((changes) => {
      if (changes.settings) fn(clean(changes.settings.newValue));
    });
  }

  function onListsChange(fn) {
    api.storage.onChanged.addListener((changes, where) => {
      if (changes.lists && where === 'local') fn(cleanLists(changes.lists.newValue));
    });
  }

  globalThis.YTC = {
    PAGES, PER_ROW_MAX, SIDEBAR_BUTTONS, SIDEBAR_CHANNELS, PARTS, WATCHED_MODES, SPEEDS, QUALITIES, DEFAULTS,
    BAR_BUTTONS, BAR_DEFAULT, PHONE_PER_ROW_MAX, START_PAGES, PRESET_MAX, PRESET_COLORS, PRESET_READY, PRESET_NAME_MAX,
    clean, cleanLists, channelFrom, load, save, onChange, loadLists, saveLists, onListsChange,
    GROUPS_MAX, GROUP_NAME_MAX, newGroupId, groupName, cleanGroups, loadGroups, changeGroups, onGroupsChange,
    presetOf, withPreset, isPreset, pressPreset, loadPresets, savePreset, onPresetsChange, loadPresetBack, savePresetBack,
    SUPPORT_URL, SUPPORT_TEST, SUPPORT_EMOTES, supportEmoteUrl, loadSupport, onSupportChange, supportMinute, supportDue, supportEmote, supportAsked, supportNever,
  };
})();
