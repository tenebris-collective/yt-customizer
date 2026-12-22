// Settings popup. One tab per group of settings:
//  - Layout: videos per row (one slider per kind of page; 0 on a slider means Auto), and
//    the "All subscriptions" page as a grid.
//  - Feeds: one switch per part of the feeds that can be hidden, and the marks in search.
//  - Look: what happens to watched videos, previews on hover, calmer titles and pictures.
//  - Block: the lists of blocked channels and words.
//  - Groups: the subscription groups: rename, order, delete, take channels out. (They are
//    made on YouTube's "All subscriptions" page.) Only on a computer.
//  - Panel: one switch for the tidy side panel, one per button of its top block, two for
//    the list of channels under them; and the switch for the logo above it.
//  - Video: one switch per part of the video page that can be hidden, and how videos play.
//  - More: the number on the bell, quick setups, and saving all settings to a file.
// The same page opens in a tab of its own (popup.html?page) to load such a file: a file
// chooser opened from a popup closes the popup in some browsers.
//
// On a phone (YouTube's mobile site, in the app or a mobile browser) the page is the whole
// screen, and some groups differ: the numbers per row are the phone's own, there is no
// side panel but a bottom bar, and what the mobile site does not have is left out.
// popup.html?phone shows the phone's page in a desktop browser, for testing; the app
// opens popup.html?app, which adds what only the app has.
(async () => {
  'use strict';

  const { YTC } = globalThis;
  const api = globalThis.browser ?? globalThis.chrome;
  const params = new URLSearchParams(location.search);
  const inApp = params.has('app');
  const phone = inApp || params.has('phone') || /\bAndroid\b/.test(navigator.userAgent);
  // In a tab of its own a file chooser can be opened; a popup would close under it.
  let inTab = phone || params.has('page');
  document.documentElement.classList.add(phone ? 'phone' : 'desktop');
  if (inApp) document.documentElement.classList.add('app');
  if (params.has('page')) document.documentElement.classList.add('page');
  // Opened as the browser's "options" page, the popup is in a tab as well.
  if (!inTab) {
    api.tabs.getCurrent().then((tab) => {
      if (!tab) return;
      inTab = true;
      document.documentElement.classList.add('page');
    }).catch(() => {});
  }
  let settings = await YTC.load();
  let lists = await YTC.loadLists();
  const $ = (id) => document.getElementById(id);

  // ---- tabs ----
  // The popup opens on the tab that was used last.

  const tabs = Array.from(document.querySelectorAll('.tabs [data-tab]')).filter((t) => !(phone && t.dataset.only === 'desktop'));
  const panels = Array.from(document.querySelectorAll('[data-panel]'));

  function showTab(name) {
    const known = tabs.some((t) => t.dataset.tab === name) ? name : tabs[0].dataset.tab;
    for (const tab of tabs) tab.setAttribute('aria-selected', String(tab.dataset.tab === known));
    for (const panel of panels) panel.hidden = panel.dataset.panel !== known;
    try {
      localStorage.setItem('tab', known);
    } catch {
      // not remembered, then
    }
  }

  for (const tab of tabs) tab.addEventListener('click', () => showTab(tab.dataset.tab));
  let lastTab = null;
  try {
    lastTab = location.hash.slice(1) || localStorage.getItem('tab');
  } catch {
    // start on the first tab
  }
  showTab(lastTab);

  // ---- what the YouTube page in front says about itself ----
  // content.js answers; any other tab does not, and then no note is shown.

  const SIDEBAR_NOTES = {
    changed: 'Panel not changed here. The extension needs an update.',
    'signed-out': 'Sign in to YouTube to use the tidy side panel.',
  };
  const BAR_NOTES = {
    changed: 'Bar not changed here. The extension needs an update.',
  };
  let status = null; // the last answer
  let statusTimer = 0;

  // A shelf on Home that still shows with "Other shelves" switched off (content.js: shelvesStatus).
  function shelvesNote(shelf) {
    if (!shelf || typeof shelf.build !== 'string') return '';
    const signs = Array.isArray(shelf.signs) ? shelf.signs.filter((sign) => typeof sign === 'string') : [];
    if (signs.length) return `A shelf stays here because it has an ad in it; ads are never hidden. (${signs.join(', ')})`;
    return `A shelf still shows here. The extension needs an update. (${shelf.build})`;
  }

  function showNote(el, text) {
    el.textContent = text || '';
    el.hidden = !text;
  }

  async function frontTab() {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    return tab;
  }

  // On a phone this page covers YouTube, so the page in front is this one: ask every
  // page, the one used last first (that is this page itself, which does not answer, and
  // then the page the user came from), and take the first answer of YouTube's mobile site.
  async function askPhone() {
    const tabs = await api.tabs.query({});
    tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    for (const tab of tabs) {
      try {
        const reply = await api.tabs.sendMessage(tab.id, { type: 'ytc-status' });
        if (reply && reply.phone) return reply;
      } catch {
        // not a YouTube page
      }
    }
    return null;
  }

  async function showStatus() {
    let reply = null;
    try {
      reply = phone ? await askPhone() : await api.tabs.sendMessage((await frontTab()).id, { type: 'ytc-status' });
    } catch {
      // not a YouTube tab
    }
    status = reply || null;
    $('backup').hidden = !(reply && reply.layout === 'backup');
    $('layout-note').hidden = !(reply && reply.layout === 'changed');
    showNote($('bar-note'), reply ? BAR_NOTES[reply.bar] : '');
    $('search-note').hidden = !(reply && reply.search === 'changed');
    showNote($('sidebar-note'), reply ? SIDEBAR_NOTES[reply.sidebar] : '');
    $('channels-note').hidden = !(reply && reply.channels === 'changed');
    $('logo-note').hidden = !(reply && reply.logo === 'changed');
    $('feeds-note').hidden = !(reply && reply.feeds === 'changed');
    showNote($('shelves-note'), shelvesNote(reply && reply.shelves));
    showPreviews();
    showHere();
  }

  // The page needs a moment to rearrange itself after a change.
  function showStatusSoon() {
    clearTimeout(statusTimer);
    statusTimer = setTimeout(showStatus, 700);
  }

  // What this page has written and not yet heard back. The store reports every change,
  // this page's own too; such an echo must not put back the state from before a change
  // that was made here in the meantime.
  let unheard = [];

  function change(next) {
    settings = next;
    unheard.push(JSON.stringify(YTC.clean(next)));
    if (unheard.length > 50) unheard.shift();
    YTC.save(settings);
    forgetUndo();
    showStatusSoon();
  }

  // A row with a name and an on/off switch.
  function switchRow(label, hint) {
    const row = document.createElement('label');
    row.className = 'toggle';
    if (hint) row.title = hint;
    const name = document.createElement('span');
    name.textContent = label;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'switch';
    row.append(name, box);
    return { row, box };
  }

  // A switch that is one true-or-false setting: read(settings) gives it, write(settings, on) the settings with it changed.
  const plain = [];
  function bind(id, read, write) {
    const box = $(id);
    plain.push(() => { box.checked = read(settings); });
    box.addEventListener('change', () => change(write(settings, box.checked)));
  }

  // ---- videos per row ----

  const sliders = Array.from(document.querySelectorAll('input[type="range"][data-page]'));

  // Put a number on a slider and beside it; 0 reads "Auto".
  function showNumber(slider, n) {
    slider.value = String(n);
    const out = document.querySelector(`output[for="${slider.id}"]`);
    out.textContent = n ? String(n) : 'Auto';
    out.classList.toggle('auto', !n);
  }

  // A phone has numbers of its own: what suits a wide screen does not suit a narrow one.
  const rows = (s) => (phone ? s.phone.perRow : s.perRow);
  const withRows = (s, next) => (phone ? { ...s, phone: { ...s.phone, perRow: next } } : { ...s, perRow: next });
  const showSlider = (slider) => showNumber(slider, rows(settings)[slider.dataset.page] || 0);

  for (const slider of sliders) {
    slider.max = String(phone ? YTC.PHONE_PER_ROW_MAX : YTC.PER_ROW_MAX);
    slider.addEventListener('input', () => {
      change(withRows(settings, { ...rows(settings), [slider.dataset.page]: Number(slider.value) }));
      showSlider(slider);
    });
  }

  // ---- the "All subscriptions" page ----

  const channelsGrid = $('channels-grid');
  const channelsPerRow = $('channels-per-row');
  channelsPerRow.max = String(YTC.PER_ROW_MAX);

  function showChannels() {
    channelsGrid.checked = settings.channels.grid;
    showNumber(channelsPerRow, settings.channels.perRow);
    // The number does nothing while the grid is off.
    channelsPerRow.disabled = !settings.channels.grid;
    channelsPerRow.closest('.row').classList.toggle('off', !settings.channels.grid);
  }

  channelsGrid.addEventListener('change', () => {
    change({ ...settings, channels: { ...settings.channels, grid: channelsGrid.checked } });
    showChannels();
  });
  channelsPerRow.addEventListener('input', () => {
    change({ ...settings, channels: { ...settings.channels, perRow: Number(channelsPerRow.value) } });
    showChannels();
  });

  // ---- parts of YouTube that can be switched off ----
  // A switch that is on means the part is shown; the settings keep the ones switched off.

  const partSwitches = [];

  for (const part of YTC.PARTS) {
    const { id, area } = part;
    const list = document.querySelector(`.parts[data-area="${area}"]`);
    if (!list || (phone ? part.phone === false : part.desktop === false)) continue;
    const { row, box } = switchRow((phone && part.phoneLabel) || part.label, (phone && part.phoneHint) || part.hint);
    box.dataset.part = id;
    list.append(row);
    partSwitches.push(box);
    box.addEventListener('change', () => {
      const hide = settings.hide.filter((x) => x !== id);
      if (!box.checked) hide.push(id);
      change({ ...settings, hide });
    });
  }

  function showParts() {
    for (const box of partSwitches) box.checked = !settings.hide.includes(box.dataset.part);
  }

  // ---- watched videos ----

  const watchedMode = $('watched-mode');
  const watchedFrom = $('watched-from');

  function showWatched() {
    watchedMode.value = settings.watched.mode;
    watchedFrom.value = String(settings.watched.from);
    document.querySelector('output[for="watched-from"]').textContent = `${settings.watched.from}%`;
    // The share means nothing while watched videos are simply shown.
    const idle = settings.watched.mode === 'show';
    watchedFrom.disabled = idle;
    $('watched-from-row').classList.toggle('off', idle);
  }

  watchedMode.addEventListener('change', () => {
    change({ ...settings, watched: { ...settings.watched, mode: watchedMode.value } });
    showWatched();
  });
  watchedFrom.addEventListener('input', () => {
    change({ ...settings, watched: { ...settings.watched, from: Number(watchedFrom.value) } });
    showWatched();
  });

  // ---- previews on hover ----
  // The switch is YouTube's own setting. Until the user has used the switch here, it shows
  // what YouTube has (as far as the page in front can tell). YouTube reads the setting when
  // a page loads, so after a change the page has to be loaded again.

  const previewsBox = $('previews');

  function showPreviews() {
    const known = status && status.previews;
    previewsBox.checked = settings.previews === null ? !(known && known.off) : settings.previews;
    $('previews-note').hidden = !(known && known.off !== known.offAtLoad);
  }

  previewsBox.addEventListener('change', () => change({ ...settings, previews: previewsBox.checked }));
  $('previews-reload').addEventListener('click', async () => {
    try {
      await api.tabs.reload((await frontTab()).id);
    } catch {
      // the tab is gone
    }
    $('previews-note').hidden = true;
    // The page takes a while to come back; ask it a few times.
    for (const ms of [1500, 3500, 6000]) setTimeout(showStatus, ms);
  });

  // ---- single switches ----

  bind('logo-subs', (s) => s.logoToSubs, (s, on) => ({ ...s, logoToSubs: on }));
  bind('mark-search', (s) => s.markSearch, (s, on) => ({ ...s, markSearch: on }));
  bind('calm-titles', (s) => s.calm.titles, (s, on) => ({ ...s, calm: { ...s.calm, titles: on } }));
  bind('calm-thumbs', (s) => s.calm.thumbs, (s, on) => ({ ...s, calm: { ...s.calm, thumbs: on } }));
  bind('calm-thumbs-subs', (s) => s.calm.thumbsSubs, (s, on) => ({ ...s, calm: { ...s.calm, thumbsSubs: on } }));
  bind('per-channel', (s) => s.player.perChannel, (s, on) => ({ ...s, player: { ...s.player, perChannel: on } }));
  bind('theater', (s) => s.player.theater, (s, on) => ({ ...s, player: { ...s.player, theater: on } }));
  bind('no-autoplay', (s) => s.player.noAutoplay, (s, on) => ({ ...s, player: { ...s.player, noAutoplay: on } }));
  bind('no-pause', (s) => s.player.noPause, (s, on) => ({ ...s, player: { ...s.player, noPause: on } }));

  // ---- speed and picture quality ----

  const QUALITY_NAMES = { 1440: '1440p (2K)', 2160: '2160p (4K)', 4320: '4320p (8K)' };

  function fillChoice(select, values, name) {
    const first = new Option('YouTube’s own', '0');
    select.append(first, ...values.map((v) => new Option(name(v), String(v))));
  }

  const speed = $('speed');
  const quality = $('quality');
  fillChoice(speed, YTC.SPEEDS, (v) => (v === 1 ? '1× (normal)' : `${v}×`));
  fillChoice(quality, [...YTC.QUALITIES].reverse(), (v) => QUALITY_NAMES[v] || `${v}p`);
  speed.addEventListener('change', () => change({ ...settings, player: { ...settings.player, speed: Number(speed.value) } }));
  quality.addEventListener('change', () => change({ ...settings, player: { ...settings.player, quality: Number(quality.value) } }));

  function showPlayer() {
    speed.value = String(settings.player.speed);
    quality.value = String(settings.player.quality);
  }

  // ---- side panel ----

  const sidebarOn = $('sidebar-on');
  const buttonList = $('sidebar-buttons');
  const buttonSwitches = [];

  // Switch a part of the tidy panel (a button, or the list of channels) on or off.
  function showPart(id, show) {
    const hide = settings.sidebar.hide.filter((x) => x !== id);
    if (!show) hide.push(id);
    change({ ...settings, sidebar: { ...settings.sidebar, hide } });
  }

  for (const { id, label, hint } of YTC.SIDEBAR_BUTTONS) {
    const { row, box } = switchRow(label, hint);
    box.dataset.button = id;
    buttonList.append(row);
    buttonSwitches.push(box);
    box.addEventListener('change', () => showPart(id, box.checked));
  }

  // The list of channels under the buttons: shown or not, and how long.
  const channelList = $('sidebar-list');
  const listShown = $('sidebar-channels');
  const listFill = $('sidebar-fill');
  listShown.addEventListener('change', () => {
    showPart(YTC.SIDEBAR_CHANNELS, listShown.checked);
    showSidebar();
  });
  listFill.addEventListener('change', () => change({ ...settings, sidebar: { ...settings.sidebar, fill: listFill.checked } }));
  const sideFooter = $('sidebar-footer');
  sideFooter.addEventListener('change', () => change({ ...settings, sidebar: { ...settings.sidebar, footer: sideFooter.checked } }));

  sidebarOn.addEventListener('change', () => {
    change({ ...settings, sidebar: { ...settings.sidebar, on: sidebarOn.checked } });
    showSidebar();
  });

  function showSidebar() {
    const { on, hide, fill } = settings.sidebar;
    sidebarOn.checked = on;
    buttonList.classList.toggle('off', !on);
    for (const box of buttonSwitches) {
      box.checked = !hide.includes(box.dataset.button);
      box.disabled = !on;
    }
    const list = !hide.includes(YTC.SIDEBAR_CHANNELS);
    channelList.classList.toggle('off', !on);
    listShown.checked = list;
    listShown.disabled = !on;
    // How long the list is means nothing while there is no list.
    listFill.checked = fill;
    listFill.disabled = !on || !list;
    listFill.closest('.toggle').classList.toggle('off', on && !list);
    sideFooter.checked = settings.sidebar.footer;
    sideFooter.disabled = !on;
    $('sidebar-footer-row').classList.toggle('off', !on);
  }

  // ---- the phone's bottom bar ----
  // A switch that is on means the button is in the bar; the settings keep the ones shown.

  const barOn = $('bar-on');
  const barList = $('bar-buttons');
  const barSwitches = [];

  for (const { id, label, hint } of YTC.BAR_BUTTONS) {
    const { row, box } = switchRow(label, hint);
    box.dataset.button = id;
    barList.append(row);
    barSwitches.push(box);
    box.addEventListener('change', () => {
      const show = settings.phone.bar.show.filter((x) => x !== id);
      if (box.checked) show.push(id);
      change(YTC.clean({ ...settings, phone: { ...settings.phone, bar: { ...settings.phone.bar, show } } }));
    });
  }

  barOn.addEventListener('change', () => {
    change({ ...settings, phone: { ...settings.phone, bar: { ...settings.phone.bar, on: barOn.checked } } });
    showBar();
  });

  function showBar() {
    const { on, show } = settings.phone.bar;
    barOn.checked = on;
    barList.classList.toggle('off', !on);
    for (const box of barSwitches) {
      box.checked = show.includes(box.dataset.button);
      box.disabled = !on;
    }
  }

  bind('gear', (s) => s.phone.gear, (s, on) => ({ ...s, phone: { ...s.phone, gear: on } }));
  bind('keep-place', (s) => s.phone.keepPlace, (s, on) => ({ ...s, phone: { ...s.phone, keepPlace: on } }));

  // ---- what only the app has ----

  const startPage = $('start-page');
  // (the page YouTube opens on: the app has its own choice, a PC browser has another)
  startPage.addEventListener('change', () => change(YTC.clean(phone
    ? { ...settings, phone: { ...settings.phone, start: startPage.value } }
    : { ...settings, start: startPage.value })));
  // The app watches for this address and shows its own page of extensions instead of loading it.
  $('open-extensions').addEventListener('click', () => { location.href = 'ytc-app://extensions'; });
  $('open-updates').hidden = !params.has('updates'); // only the app that updates itself says so
  $('open-updates').addEventListener('click', () => { location.href = 'ytc-app://updates'; });

  // ---- blocked channels and words ----

  const channelsEl = $('blocked-channels');
  const wordsEl = $('blocked-words');
  const hereButton = $('block-here');

  function changeLists(next) {
    lists = YTC.cleanLists(next);
    YTC.saveLists(lists);
    showLists();
  }

  function removeButton(what, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'remove';
    button.textContent = '×';
    button.title = `Unblock ${what}`;
    button.setAttribute('aria-label', button.title);
    button.addEventListener('click', onClick);
    return button;
  }

  function emptyLine(text) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = text;
    return li;
  }

  function showLists() {
    channelsEl.replaceChildren(...lists.channels.map((c, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = c.name || c.handle || c.id;
      if (c.name && c.handle) {
        const handle = document.createElement('small');
        handle.textContent = c.handle;
        name.append(handle);
      } else if (c.handle && !c.id) {
        // Added by its @handle and not met on YouTube yet: some pages show a channel
        // without its handle, and there this entry cannot match until it is known.
        const note = document.createElement('small');
        note.textContent = 'not found on YouTube yet';
        note.title = 'Some pages show a channel without its @handle. There this entry starts to work after YouTube has shown the channel once, for example on its own page. A channel added by its name works everywhere at once.';
        name.append(note);
      }
      li.append(name, removeButton(c.name || c.handle || c.id, () => changeLists({ ...lists, channels: lists.channels.filter((x, j) => j !== i) })));
      return li;
    }));
    if (!lists.channels.length) channelsEl.append(emptyLine('No channel is blocked.'));
    wordsEl.replaceChildren(...lists.words.map((w) => {
      const li = document.createElement('li');
      const word = document.createElement('span');
      word.textContent = w;
      li.append(word, removeButton(`“${w}”`, () => changeLists({ ...lists, words: lists.words.filter((x) => x !== w) })));
      return li;
    }));
    if (!lists.words.length) wordsEl.append(emptyLine('No word is blocked.'));
    showHere();
  }

  const sameChannel = (a, b) => (a.id && a.id === b.id) || (a.handle && a.handle === b.handle) || (!a.id && !a.handle && a.name.toLowerCase() === (b.name || '').toLowerCase());

  // A field that did not take what was typed shakes its border red for a moment.
  function refuse(input) {
    input.style.borderColor = 'var(--accent)';
    setTimeout(() => { input.style.borderColor = ''; }, 900);
  }

  $('channel-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('channel-input');
    const entry = YTC.channelFrom(input.value);
    if (!entry) {
      refuse(input);
      return;
    }
    if (!lists.channels.some((c) => sameChannel(c, entry) || sameChannel(entry, c))) changeLists({ ...lists, channels: [...lists.channels, entry] });
    input.value = '';
  });

  $('word-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('word-input');
    const word = input.value.trim().toLowerCase();
    if (word.length < 2) {
      refuse(input);
      return;
    }
    if (!lists.words.includes(word)) changeLists({ ...lists, words: [...lists.words, word] });
    input.value = '';
  });

  // On a channel's page or a video: one click blocks the channel showing.
  function showHere() {
    const here = status && status.here;
    const known = here && lists.channels.some((c) => sameChannel(c, here));
    hereButton.hidden = !here || known;
    if (here) hereButton.textContent = `Block “${here.name || here.handle}”`;
  }

  hereButton.addEventListener('click', () => {
    const here = status && status.here;
    if (here) changeLists({ ...lists, channels: [...lists.channels, { id: here.id, handle: here.handle, name: here.name }] });
  });

  // ---- subscription groups ----
  // Every change goes through YTC.changeGroups, which changes what is stored at that moment.
  // Groups are found by their id there, never by their place in the list shown here.

  const CHANNELS_STEP = 100; // channels shown at first in an open group, and added by "Show more"
  const groupsEl = $('groups-list');
  const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  let groups = null; // null: not read (yet)
  // The open group (one at a time), what is being done with it ('', 'rename' or 'delete'),
  // the name being typed, the text to find a channel by, and how many channels show.
  let at = { id: '', doing: '', draft: '', find: '', show: CHANNELS_STEP };
  const openGroup = (id) => { at = { id, doing: '', draft: '', find: '', show: CHANNELS_STEP }; };

  bind('groups-on', (s) => s.groups.on, (s, on) => ({ ...s, groups: { ...s.groups, on } }));
  bind('groups-panel', (s) => s.groups.panel, (s, panel) => ({ ...s, groups: { ...s.groups, panel } }));
  bind('groups-feeds', (s) => s.groups.feeds, (s, feeds) => ({ ...s, groups: { ...s.groups, feeds } }));
  // The other switches do nothing while the groups are off.
  function showGroupSwitches() {
    for (const id of ['groups-panel', 'groups-feeds']) {
      $(id).disabled = !settings.groups.on;
      $(`${id}-row`).classList.toggle('off', !settings.groups.on);
    }
  }
  plain.push(showGroupSwitches);
  $('groups-on').addEventListener('change', showGroupSwitches);
  $('groups-page').addEventListener('click', () => api.tabs.create({ url: 'https://www.youtube.com/feed/channels' }));

  function groupsTrouble(text, again) {
    $('groups-text').textContent = text;
    $('groups-again').hidden = !again;
    $('groups-note').hidden = !text;
  }

  // A button of the list. `key` names it, so that the focus finds it again after a redraw.
  function groupButton(className, text, key, label, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    button.dataset.key = key;
    if (label) {
      button.title = label;
      button.setAttribute('aria-label', label);
    }
    button.addEventListener('click', onClick);
    return button;
  }

  // Change the stored groups, then `then()`, then redraw with the focus on the first of the keys that is there.
  async function editGroups(fn, then, ...focus) {
    try {
      const next = await YTC.changeGroups(fn);
      groupsTrouble('');
      groups = next;
      if (then) then();
      showGroups(...focus);
    } catch {
      groupsTrouble('This could not be saved. Nothing was changed.');
    }
  }
  const editGroup = (id, fn, then, ...focus) => editGroups((all) => {
    const group = all.list.find((g) => g.id === id);
    if (!group) return null; // deleted in another tab
    fn(group, all);
    return all;
  }, then, ...focus);

  function moveGroup(group, by) {
    const way = by < 0 ? 'up' : 'down';
    editGroup(group.id, (g, all) => {
      const from = all.list.indexOf(g);
      const to = Math.min(all.list.length - 1, Math.max(0, from + by));
      all.list.splice(from, 1);
      all.list.splice(to, 0, g);
    }, () => {
      const place = groups.list.findIndex((g) => g.id === group.id) + 1;
      if (place) $('groups-say').textContent = `${group.name}: ${place} of ${groups.list.length}`;
    }, `${way}:${group.id}`, `${way === 'up' ? 'down' : 'up'}:${group.id}`);
  }

  function renameForm(group) {
    const form = document.createElement('form');
    form.className = 'add rename';
    const input = document.createElement('input');
    input.type = 'text';
    input.dir = 'auto';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = at.draft;
    input.dataset.key = 'name';
    input.setAttribute('aria-label', `New name of “${group.name}”`);
    input.addEventListener('input', (event) => {
      // (maxlength would count an emoji as two signs or more)
      const signs = Array.from(input.value);
      if (!event.isComposing && signs.length > YTC.GROUP_NAME_MAX) input.value = signs.slice(0, YTC.GROUP_NAME_MAX).join('');
      at.draft = input.value;
    });
    const save = document.createElement('button');
    save.type = 'submit';
    save.textContent = 'Save';
    save.dataset.key = 'name-save';
    const stop = () => {
      at.doing = '';
      showGroups('rename');
    };
    form.append(input, save, groupButton('', 'Cancel', 'name-cancel', '', stop));
    form.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault(); // (Escape would close the popup)
      stop();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = YTC.groupName(input.value);
      if (!name) {
        refuse(input);
        return;
      }
      editGroup(group.id, (g) => { g.name = name; }, () => { at.doing = ''; }, 'rename');
    });
    return form;
  }

  function groupHead(group, i, last) {
    const open = at.id === group.id;
    const head = document.createElement('div');
    head.className = 'head';
    const opener = groupButton('open', '', `open:${group.id}`, '', () => {
      openGroup(open ? '' : group.id);
      showGroups(`open:${group.id}`);
    });
    opener.setAttribute('aria-expanded', String(open));
    const name = document.createElement('span');
    name.className = 'name';
    name.dir = 'auto';
    name.textContent = group.name;
    name.title = group.name;
    const size = document.createElement('small');
    size.textContent = count(group.channels.length, 'channel');
    opener.append(name, ' ', size);
    const up = groupButton('move', '↑', `up:${group.id}`, `Move “${group.name}” up`, () => moveGroup(group, -1));
    const down = groupButton('move', '↓', `down:${group.id}`, `Move “${group.name}” down`, () => moveGroup(group, 1));
    up.disabled = i === 0;
    down.disabled = i === last;
    head.append(opener, up, down);
    return head;
  }

  function deleteQuestion(group) {
    const box = document.createElement('div');
    box.className = 'sure';
    const text = document.createElement('p');
    text.id = 'group-sure';
    text.textContent = 'Delete this group? You stay subscribed to its channels.';
    const yes = groupButton('', 'Delete', 'delete-yes', '', () => {
      const place = groups.list.findIndex((g) => g.id === group.id);
      const near = groups.list[place + 1] || groups.list[place - 1];
      editGroups((all) => ({ ...all, list: all.list.filter((g) => g.id !== group.id) }), () => {
        openGroup('');
        $('groups-say').textContent = `${group.name} is deleted.`;
        if (!near) $('groups-page').focus();
      }, near && `open:${near.id}`);
    });
    const no = groupButton('', 'Keep', 'delete-no', '', () => {
      at.doing = '';
      showGroups('delete');
    });
    for (const button of [yes, no]) button.setAttribute('aria-describedby', text.id);
    const line = document.createElement('div');
    line.className = 'actions';
    line.append(yes, no);
    box.append(text, line);
    return box;
  }

  // The channels of the open group. A group can have 2000: only a part is drawn at first.
  function fillChannels(ul, group) {
    const find = at.find.trim().toLowerCase();
    const found = find ? group.channels.filter((c) => [c.name, c.handle, c.id].some((x) => x.toLowerCase().includes(find))) : group.channels;
    const shown = found.slice(0, at.show);
    ul.replaceChildren(...shown.map((c, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'name';
      name.dir = 'auto';
      const called = c.name || c.handle || c.id;
      name.textContent = called;
      if (c.name && c.handle) {
        const handle = document.createElement('small');
        handle.textContent = c.handle;
        name.append(handle);
      }
      const near = shown[i + 1] || shown[i - 1];
      li.append(name, groupButton('remove', '×', `out:${c.id}`, `Take ${called} out of this group`, () => {
        editGroup(group.id, (g) => { g.channels = g.channels.filter((x) => x.id !== c.id); }, () => {
          $('groups-say').textContent = `${called} is out of the group.`;
        }, near && `out:${near.id}`, 'find', `open:${group.id}`);
      }));
      return li;
    }));
    if (!group.channels.length) ul.append(emptyLine('No channel is in this group.'));
    else if (!found.length) ul.append(emptyLine('No channel found.'));
    if (found.length > shown.length) {
      const li = document.createElement('li');
      li.append(groupButton('link', `Show more (${found.length - shown.length} left)`, 'more', '', () => {
        const next = found[shown.length];
        at.show += CHANNELS_STEP;
        showGroups(`out:${next.id}`);
      }));
      ul.append(li);
    }
  }

  function groupBody(group) {
    const body = document.createElement('div');
    body.className = 'inside';
    if (at.doing === 'delete') {
      body.append(deleteQuestion(group));
    } else if (!at.doing) {
      const line = document.createElement('div');
      line.className = 'do';
      line.append(
        groupButton('link', 'Rename', 'rename', '', () => {
          at.doing = 'rename';
          at.draft = group.name;
          showGroups('name');
          document.activeElement.select?.();
        }),
        groupButton('link', 'Delete', 'delete', '', () => {
          at.doing = 'delete';
          showGroups('delete-no');
        }),
      );
      body.append(line);
    }
    const ul = document.createElement('ul');
    ul.className = 'list';
    ul.setAttribute('aria-label', `Channels in “${group.name}”`);
    if (group.channels.length > 10) {
      const find = document.createElement('input');
      find.type = 'text';
      find.className = 'find';
      find.placeholder = 'Find a channel in this group';
      find.setAttribute('aria-label', find.placeholder);
      find.autocomplete = 'off';
      find.spellcheck = false;
      find.value = at.find;
      find.dataset.key = 'find';
      find.addEventListener('input', () => {
        at.find = find.value;
        at.show = CHANNELS_STEP;
        fillChannels(ul, group);
        ul.scrollTop = 0;
      });
      body.append(find);
    } else {
      at.find = '';
    }
    fillChannels(ul, group);
    body.append(ul);
    return body;
  }

  // Draw the list anew. The focus goes to the first of the keys that is there; without
  // keys (the groups were changed somewhere else) it stays where it was, as does the cursor.
  function showGroups(...focus) {
    if (phone || !groups) return;
    const before = groupsEl.contains(document.activeElement) ? document.activeElement : null;
    const cursor = before && before.type === 'text' ? [before.selectionStart, before.selectionEnd] : null;
    const scrolled = groupsEl.querySelector('.list')?.scrollTop || 0;
    if (at.id && !groups.list.some((g) => g.id === at.id)) openGroup('');
    groupsEl.replaceChildren(...groups.list.map((group, i) => {
      const li = document.createElement('li');
      const open = at.id === group.id;
      li.append(open && at.doing === 'rename' ? renameForm(group) : groupHead(group, i, groups.list.length - 1));
      if (open) li.append(groupBody(group));
      return li;
    }));
    if (!groups.list.length) groupsEl.append(emptyLine('No groups yet.'));
    const list = groupsEl.querySelector('.list');
    if (list) list.scrollTop = scrolled;
    const keys = focus.filter(Boolean);
    if (!keys.length && before) keys.push(before.dataset.key, `open:${at.id}`);
    const all = Array.from(groupsEl.querySelectorAll('[data-key]'));
    const target = keys.map((key) => all.find((el) => el.dataset.key === key && !el.disabled)).find(Boolean);
    if (!target) return;
    target.focus();
    if (cursor && target.dataset.key === before.dataset.key) target.setSelectionRange(...cursor);
  }

  async function readGroups() {
    try {
      let [now, again] = await Promise.all([YTC.loadGroups(), YTC.loadGroups()]);
      // A stored group without a proper id gets a new one at every reading, and could then
      // not be found again to change it: such ids are stored once.
      if (now.list.some((g, i) => again.list[i]?.id !== g.id)) now = await YTC.changeGroups((all) => all);
      groups = now;
      groupsTrouble('');
      showGroups();
    } catch {
      groups = null;
      groupsEl.replaceChildren();
      groupsTrouble('Your groups could not be read. Nothing was changed.', true);
    }
  }

  if (!phone) {
    $('groups-again').addEventListener('click', readGroups);
    readGroups();
    YTC.onGroupsChange((next) => {
      if (groups && JSON.stringify(next) === JSON.stringify(groups)) return; // this page's own change
      groups = next;
      groupsTrouble('');
      showGroups();
    });
  }

  // ---- reset, and undo ----
  // "Reset all" and a press on a preset change many settings at once. What was set before
  // is kept until the next change, so that one click undoes it.

  function showUndo(text) {
    $('preset-text').textContent = text || '';
    $('preset-note').hidden = !text;
  }

  function forgetUndo() {
    if ($('preset-note').hidden) return;
    showUndo('');
    api.storage.local.remove('undo').catch(() => {});
  }

  async function keepUndo(undo) {
    try {
      await api.storage.local.set({ undo });
    } catch {
      // no undo, then
    }
    showUndo(undo.text);
  }

  // Every setting back to the start, and the ready-made presets back as they came (what
  // they hold, their letters, colours and names). The user's other presets stay.
  $('preset-reset').addEventListener('click', async () => {
    const before = settings;
    const ready = YTC.PRESET_READY.length;
    const held = saved.slice(0, ready);
    const fresh = YTC.clean(null);
    change({
      ...fresh,
      // Previews are YouTube's own setting: put back on if it was switched off from here.
      previews: settings.previews === false ? true : null,
      presets: { ...settings.presets, list: settings.presets.list.map((look, i) => (i < ready ? fresh.presets.list[i] : look)) },
    });
    YTC.PRESET_READY.forEach((r, i) => {
      saved[i] = { ready: r.id };
      YTC.savePreset(i, saved[i]).catch(() => {});
    });
    showAll();
    await keepUndo({ settings: before, text: 'All settings are back to the start.', presets: held });
  });

  $('preset-undo').addEventListener('click', async () => {
    try {
      const { undo } = await api.storage.local.get('undo');
      if (undo && undo.settings) {
        change(YTC.clean(undo.settings));
        if (Array.isArray(undo.presets)) {
          undo.presets.forEach((kept, i) => {
            saved[i] = kept && typeof kept === 'object' ? kept : null;
            YTC.savePreset(i, saved[i]).catch(() => {});
          });
        }
        showAll();
      }
    } catch {
      // nothing to put back
    }
    showUndo('');
    api.storage.local.remove('undo').catch(() => {});
  });

  // ---- presets ----
  // The first presets come with a ready-made setup; each preset keeps all the settings as
  // they were when "Save here" was pressed (see settings.js). Its round button here does
  // what its button on YouTube does.

  let saved = await YTC.loadPresets();
  const presetsOn = $('presets-on');
  const presetsCount = $('presets-count');
  const presetList = $('preset-list');
  presetsCount.max = String(YTC.PRESET_MAX);

  const withPresets = (s, next) => ({ ...s, presets: { ...s.presets, ...next } });
  const withLook = (s, i, next) => withPresets(s, { list: s.presets.list.map((p, k) => (k === i ? { ...p, ...next } : p)) });
  const called = (look) => look.name || `Preset ${look.letter}`;
  const readyIn = (kept) => (kept && kept.ready ? YTC.PRESET_READY.find((r) => r.id === kept.ready) || null : null);

  presetsOn.addEventListener('change', () => {
    change(withPresets(settings, { on: presetsOn.checked }));
    showPresets();
  });
  presetsCount.addEventListener('input', () => {
    change(withPresets(settings, { count: Number(presetsCount.value) }));
    showPresets();
  });

  // The rows are built once; showPresets() fills them in.
  const presetRows = Array.from({ length: YTC.PRESET_MAX }, (_, i) => {
    const row = document.createElement('div');
    row.className = 'preset';

    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'dot';
    use.addEventListener('click', async () => {
      const next = YTC.pressPreset(settings, saved[i], i, await YTC.loadPresetBack());
      if (!next) return;
      const before = settings;
      change(next.settings);
      YTC.savePresetBack(next.back);
      showAll();
      // (a press on the preset in use went back: that needs no undo)
      if (next.back) await keepUndo({ settings: before, text: `${called(settings.presets.list[i])} is set.` });
    });

    const letter = document.createElement('input');
    letter.type = 'text';
    letter.className = 'letter';
    letter.setAttribute('aria-label', `Letter of preset ${i + 1}`);
    letter.autocomplete = 'off';
    letter.addEventListener('focus', () => letter.select());
    letter.addEventListener('input', () => {
      const sign = Array.from(letter.value.trim()).pop() || ''; // the sign typed last
      if (!sign) return; // an empty field: the old letter stays until one is typed
      letter.value = sign;
      change(withLook(settings, i, { letter: sign }));
      showPresets();
    });
    letter.addEventListener('blur', () => { letter.value = settings.presets.list[i].letter; });

    const name = document.createElement('input');
    name.type = 'text';
    name.className = 'name';
    name.maxLength = YTC.PRESET_NAME_MAX;
    name.placeholder = 'Name';
    name.setAttribute('aria-label', `Name of preset ${i + 1}`);
    name.autocomplete = 'off';
    name.addEventListener('input', () => {
      change(withLook(settings, i, { name: name.value }));
      showPresets();
    });
    name.addEventListener('blur', () => { name.value = settings.presets.list[i].name; });

    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'save';
    save.textContent = 'Save here';
    save.addEventListener('click', async () => {
      saved[i] = YTC.presetOf(settings);
      showPresets();
      await YTC.savePreset(i, settings).catch(() => {});
    });

    const state = document.createElement('span');
    state.className = 'state';

    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'link';
    clear.textContent = 'Empty it';
    clear.addEventListener('click', async () => {
      saved[i] = null;
      showPresets();
      await YTC.savePreset(i, null).catch(() => {});
    });

    const colors = document.createElement('div');
    colors.className = 'colors';
    colors.setAttribute('role', 'radiogroup');
    colors.setAttribute('aria-label', `Colour of preset ${i + 1}`);
    const swatches = YTC.PRESET_COLORS.map((c) => {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.setAttribute('role', 'radio');
      swatch.setAttribute('aria-label', c.id);
      swatch.style.background = c.value;
      swatch.addEventListener('click', () => {
        change(withLook(settings, i, { color: c.id }));
        showPresets();
      });
      colors.appendChild(swatch);
      return { swatch, id: c.id };
    });

    // What a ready-made preset does; or, where the user put something else in its place,
    // the way to have it back.
    const what = document.createElement('p');
    what.className = 'what';
    const whatText = document.createElement('span');
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'link';
    const made = YTC.PRESET_READY[i];
    if (made) {
      restore.textContent = `Put “${made.name}” back`;
      restore.addEventListener('click', async () => {
        saved[i] = { ready: made.id };
        showPresets();
        await YTC.savePreset(i, saved[i]).catch(() => {});
      });
    }
    what.append(whatText, restore);

    const top = document.createElement('div');
    top.className = 'line';
    top.append(use, letter, name);
    const second = document.createElement('div');
    second.className = 'line second';
    second.append(save, state, clear);
    row.append(top, second, what, colors);
    presetList.appendChild(row);
    return { row, use, letter, name, state, clear, what, whatText, restore, swatches };
  });

  function showPresets() {
    const { on, count, list } = settings.presets;
    presetsOn.checked = on;
    presetsCount.value = String(count);
    document.querySelector('output[for="presets-count"]').textContent = String(count);
    $('presets-body').classList.toggle('off', !on);
    presetRows.forEach((r, i) => {
      const look = list[i];
      const color = YTC.PRESET_COLORS.find((c) => c.id === look.color) || YTC.PRESET_COLORS[0];
      const inUse = YTC.isPreset(settings, saved[i]);
      r.row.hidden = i >= count;
      r.use.textContent = look.letter;
      r.use.style.background = color.value;
      r.use.style.color = color.ink;
      r.use.disabled = !saved[i];
      r.use.setAttribute('aria-pressed', String(inUse));
      r.use.title = !saved[i] ? 'Nothing saved in it yet' : inUse ? `${called(look)} is in use` : `Use ${called(look)}`;
      r.use.setAttribute('aria-label', r.use.title);
      if (document.activeElement !== r.letter) r.letter.value = look.letter;
      if (document.activeElement !== r.name) r.name.value = look.name;
      const ready = readyIn(saved[i]);
      r.state.textContent = !saved[i] ? 'Empty' : inUse ? 'In use' : ready ? 'Ready-made' : 'Saved';
      r.clear.hidden = !saved[i];
      // (a ready-made setup of a newer version, which this one does not know, has no text)
      r.whatText.textContent = ready ? `${(phone && ready.whatPhone) || ready.what} ${phone ? 'Your bottom bar and videos in a row stay as they are.' : 'It sets every setting.'}` : '';
      r.restore.hidden = !YTC.PRESET_READY[i] || !!(saved[i] && saved[i].ready);
      r.what.hidden = !r.whatText.textContent && r.restore.hidden;
      for (const { swatch, id } of r.swatches) swatch.setAttribute('aria-checked', String(id === look.color));
    });
  }

  YTC.onPresetsChange((next) => {
    saved = next;
    showPresets();
  });

  // ---- backup ----

  let fileGroups = null; // the groups of a loaded file, while the question about them is open

  async function saveBackup() {
    // Groups that cannot be read are left out of the file (an empty list would say there are none).
    const kept = await YTC.loadGroups().catch(() => null);
    showNote($('backup-note'), kept ? '' : 'Your groups could not be read: the file is without them.');
    const data = { app: 'YT Customizer', kind: 'backup', version: 1, saved: new Date().toISOString(), settings, lists, presets: saved };
    if (kept) data.groups = kept;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    link.download = `yt-customizer-backup-${data.saved.slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  // The groups of the file added to those here, which come first and lose nothing. A group
  // that is in both (the same one, or one of the same name) gets the channels it lacks.
  function addedGroups(mine, theirs) {
    const list = mine.list.map((g) => ({ ...g, channels: [...g.channels] }));
    const here = [...list];
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    for (const g of theirs.list) {
      const twin = here.find((x) => x.id === g.id) || here.find((x) => same(x.name, g.name));
      if (!twin) {
        list.push(g);
        continue;
      }
      const has = new Set(twin.channels.map((c) => c.id));
      twin.channels.push(...g.channels.filter((c) => !has.has(c.id)));
    }
    return { ...mine, list };
  }

  const backupSay = (text) => showNote($('backup-note'), `${$('backup-note').textContent} ${text}`.trim());

  function closeAsk() {
    fileGroups = null;
    $('backup-ask').hidden = true;
  }

  // Put groups from the file in. make(now) gives the groups to store, or null for none.
  async function takeGroups(make) {
    let wanted = null;
    try {
      const got = await YTC.changeGroups((now) => (wanted = make(now)));
      groups = got;
      showGroups();
      if (!wanted) return;
      const channels = (all) => all.list.reduce((n, g) => n + g.channels.length, 0);
      const less = wanted.list.length > got.list.length || channels(wanted) > channels(got);
      backupSay(`Subscription groups now: ${got.list.length}.${less ? ' Not everything from the file fitted.' : ''}`);
    } catch {
      backupSay('The subscription groups could not be loaded; yours were not changed.');
    }
  }

  // The groups of a file. Where there are none yet they just go in; groups that are here
  // are never replaced without asking.
  async function loadFileGroups(raw) {
    if (raw === undefined) return; // a file from before there were groups
    const given = raw && Array.isArray(raw.list) ? raw.list.length : -1;
    const theirs = YTC.cleanGroups(raw);
    if (theirs.list.length < given || given < 0) backupSay('Some subscription groups in the file are damaged and were left out.');
    if (!theirs.list.length) return; // nothing to put in; those here stay
    let mine = 0;
    await takeGroups((now) => {
      if (!now.list.length) return theirs;
      if (JSON.stringify(now.list) !== JSON.stringify(theirs.list)) mine = now.list.length;
      return null;
    });
    if (!mine) return;
    fileGroups = theirs;
    $('backup-question').textContent = `The file has ${count(theirs.list.length, 'subscription group')}, and you have ${mine} here. What should happen?`;
    $('backup-ask').hidden = false;
    $('backup-add').focus();
  }

  function answer(id, make) {
    $(id).addEventListener('click', async () => {
      const theirs = fileGroups;
      if (!theirs) return;
      closeAsk();
      $('backup-load').focus();
      if (make) await takeGroups((now) => make(now, theirs));
      else backupSay('Your subscription groups were kept.');
    });
  }
  answer('backup-add', addedGroups);
  answer('backup-replace', (now, theirs) => theirs);
  answer('backup-keep', null);

  async function loadBackup(text) {
    closeAsk();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    if (!data || data.kind !== 'backup' || !data.settings || typeof data.settings !== 'object') {
      showNote($('backup-note'), 'This is not a YT Customizer backup file. Nothing was changed.');
      return;
    }
    const next = YTC.clean(data.settings);
    // (a file from before there were groups says nothing about their switches)
    change(data.settings.groups === undefined ? { ...next, groups: settings.groups } : next);
    changeLists(data.lists);
    // A file from before there were presets has none: those here stay as they are.
    if (Array.isArray(data.presets)) {
      saved = saved.map((_, i) => {
        const kept = data.presets[i];
        if (!kept || typeof kept !== 'object') return null;
        return typeof kept.ready === 'string' ? { ready: kept.ready } : YTC.presetOf(kept);
      });
      saved.forEach((kept, i) => YTC.savePreset(i, kept).catch(() => {}));
    }
    showAll();
    showNote($('backup-note'), `Loaded. Blocked channels: ${lists.channels.length}, blocked words: ${lists.words.length}.`);
    await loadFileGroups(data.groups);
  }

  $('backup-save').addEventListener('click', saveBackup);
  $('backup-load').addEventListener('click', () => {
    if (inTab) $('backup-file').click();
    else api.tabs.create({ url: api.runtime.getURL('popup/popup.html?page#more') });
  });
  $('backup-file').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) await loadBackup(await file.text());
  });

  // ---- show it all, and keep in step if the settings change somewhere else ----

  function showAll() {
    for (const slider of sliders) showSlider(slider);
    for (const show of plain) show();
    showParts();
    showSidebar();
    showBar();
    startPage.value = phone ? settings.phone.start : settings.start;
    showChannels();
    showWatched();
    showPreviews();
    showPlayer();
    showPresets();
  }
  // A finger cannot rest on a switch to read its tooltip: on a phone the same words are
  // written under the switch or the button.
  if (phone) {
    for (const el of document.querySelectorAll('.panel [title]')) {
      const tip = document.createElement('small');
      tip.className = 'tip';
      tip.textContent = el.dataset.phoneTitle || el.title;
      el.removeAttribute('title');
      if (el.matches('.toggle')) el.querySelector('span').append(tip);
      else el.after(tip);
    }
  }

  showAll();
  showLists();
  showStatus();
  YTC.onChange((next) => {
    const own = unheard.lastIndexOf(JSON.stringify(next));
    if (own >= 0) {
      unheard = unheard.slice(own + 1); // this page's own change (and those before it)
      if (!unheard.length) showAll(); // nothing newer is on its way: what shows is this
      return;
    }
    unheard = [];
    settings = next;
    showAll();
  });
  YTC.onListsChange((next) => {
    lists = next;
    showLists();
  });
  try {
    const { undo } = await api.storage.local.get('undo');
    if (undo && undo.text) showUndo(undo.text);
  } catch {
    // no undo to offer
  }

  // The way to support the extension, once there is an address for it (settings.js).
  if (YTC.SUPPORT_URL) {
    $('support-link').href = YTC.SUPPORT_URL;
    $('support').hidden = false;
    $('support-test').hidden = !YTC.SUPPORT_TEST;
    const remind = $('support-remind');
    const showRemind = (state) => { remind.checked = !state.never; };
    YTC.loadSupport().then(showRemind);
    YTC.onSupportChange(showRemind);
    remind.addEventListener('change', () => YTC.supportNever(!remind.checked));
  }

  // Which version is running. A copy loaded from a folder also shows the stamp of the
  // files it was loaded with (see background.js), so one can tell that an update arrived.
  let version = `Version ${api.runtime.getManifest().version}`;
  try {
    const { devStamp } = await api.storage.session.get('devStamp');
    if (devStamp) version += ` · test build ${devStamp}`;
  } catch {
    // no stamp to show
  }
  $('version').textContent = version;
})();
