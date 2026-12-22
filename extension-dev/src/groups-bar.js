// Subscription groups on the desktop Subscriptions feed (the groups: cleanGroups in
// settings.js; they are made on the "All subscriptions" page by groups-edit.js).
//
// Puts a row of buttons above the videos ("All", one per group, a link for editing). The
// chosen group's channels go to page-cards.js in the data-ytc-groups attribute of <html>;
// it marks the cards of other channels, and rules in content.js hide those on this feed.
//
// The chosen group belongs to the tab: its id is in sessionStorage under "ytc-group" ("" or
// nothing: all videos). groups-panel.js (the groups in the side panel) uses the same key:
//   it writes an id and sends "ytc-group-open"; this script then shows that group;
//   this script sends "ytc-group-changed" every time the chosen group has changed.
// groups-feed.js (more videos for a quiet group) asks YTC.groupView, at the end of this file.
//
// YouTube loads more videos whenever the end of the feed is in view. With most videos of
// a batch hidden the end would stay in view and YouTube would load without stopping. So
// while a group is chosen, YouTube's "load more" element is hidden (ytc-groups-hold on
// <html>) and shown for one batch at a time: until SCREENS screens of videos are there or
// MAX_BATCHES batches were loaded. Then it stays hidden until the user presses "Load more".
(() => {
  'use strict';

  const { YTC } = globalThis;
  const root = document.documentElement;

  const KEY = 'ytc-group';
  const PASSED = 'data-ytc-groups';
  const HOLD = 'ytc-groups-hold';
  const BAR = 'ytc-groups-bar';
  const FOOT = 'ytc-groups-foot';
  const STYLE = 'ytc-groups-style';
  const EDIT_URL = '/feed/channels';
  const FEED = '/feed/subscriptions';
  const BROWSE = 'ytd-browse[page-subtype="subscriptions"]';
  const GRID = `${BROWSE}:not([hidden]) ytd-rich-grid-renderer:not([is-shorts-grid])`;
  const AD = 'ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer';

  const SCREENS = 2;
  const MAX_BATCHES = 6;
  const SETTLE_MS = 350; // a batch arrives in pieces, and page-cards.js needs a moment to mark it
  const STUCK_MS = 15000; // YouTube loads nothing although the end is in view

  // (YouTube uses a page's element again for other pages: the row shows on this feed only)
  const CSS = `
.${BAR},.${FOOT}{display:none;font-family:Roboto,Arial,sans-serif;--ytc-text:#0f0f0f;--ytc-soft:#606060;--ytc-chip:rgba(0,0,0,.05);--ytc-chip-over:rgba(0,0,0,.1);--ytc-on:#0f0f0f;--ytc-on-text:#fff;--ytc-link:#065fd4;color:var(--ytc-text)}
html[dark] .${BAR},html[dark] .${FOOT}{--ytc-text:#f1f1f1;--ytc-soft:#aaa;--ytc-chip:rgba(255,255,255,.1);--ytc-chip-over:rgba(255,255,255,.2);--ytc-on:#f1f1f1;--ytc-on-text:#0f0f0f;--ytc-link:#3ea6ff}
${BROWSE} .${BAR}{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:24px 24px 0}
${BROWSE} .${FOOT}:not([hidden]){display:flex;flex-direction:column;align-items:center;gap:16px;padding:24px 24px 48px}
.${BAR} button,.${FOOT} button{appearance:none;border:0;margin:0;cursor:pointer;font:500 14px/20px Roboto,Arial,sans-serif;color:var(--ytc-text);background:var(--ytc-chip)}
.${BAR} button{border-radius:8px;padding:6px 12px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${FOOT} button{border-radius:18px;padding:8px 16px}
.${FOOT} button[hidden]{display:none}
.${BAR} button:hover,.${FOOT} button:hover{background:var(--ytc-chip-over)}
.${BAR} button[aria-pressed="true"]{background:var(--ytc-on);color:var(--ytc-on-text)}
.${FOOT} button[aria-disabled="true"]{cursor:default;color:var(--ytc-soft)}
.${BAR} a{font-size:14px;line-height:20px;padding:6px 4px;border-radius:4px;color:var(--ytc-link);text-decoration:none}
.${BAR} a:hover{text-decoration:underline}
.${BAR} button:focus-visible,.${BAR} a:focus-visible,.${FOOT} button:focus-visible{outline:2px solid var(--ytc-link);outline-offset:2px}
.${BAR} span,.${FOOT} div{font-size:14px;line-height:20px;color:var(--ytc-soft)}
`;

  let on = false; // settings.groups.on
  let groups = null; // null until they have been read
  let active = ''; // the chosen group's id
  let shownAs = ''; // what the chosen group was when it was last passed on

  const onFeed = () => location.pathname.replace(/\/$/, '') === FEED;
  const groupOf = (id) => (id && groups && groups.list.find((g) => g.id === id)) || null;

  function stored() {
    try { return sessionStorage.getItem(KEY) || ''; } catch { return active; }
  }
  function store(id) {
    try { sessionStorage.setItem(KEY, id); } catch { /* the choice cannot be kept, then */ }
  }

  function el(tag, cls, text) {
    const made = document.createElement(tag);
    if (cls) made.className = cls;
    if (text) made.textContent = text;
    return made;
  }

  // ---- the chosen group ----

  // Tell page-cards.js. It marks the cards at once, while the event is being sent.
  function pass() {
    const group = on ? groupOf(active) : null;
    // (the grid of Shorts at /feed/subscriptions/shorts is another page, never touched)
    const elsewhere = location.pathname.startsWith(`${FEED}/`);
    const text = group && !elsewhere ? JSON.stringify({ channels: group.channels.map(({ id, handle }) => ({ id, handle })) }) : null;
    if (root.getAttribute(PASSED) === text) return;
    if (text === null) root.removeAttribute(PASSED);
    else root.setAttribute(PASSED, text);
    document.dispatchEvent(new CustomEvent('ytc-groups'));
  }

  // Bring everything in line with the key in sessionStorage, the groups and the switch.
  function follow() {
    if (!groups) return;
    const before = active;
    const group = on ? groupOf(stored()) : null;
    active = group ? group.id : '';
    // The chosen group was deleted: forget it. (An id that was never known here is left:
    // the list with a group made a moment ago may still be on its way.)
    if (before && on && !groupOf(before) && stored() === before) store('');
    const now = group ? JSON.stringify([group.id, group.channels.map((c) => c.id)]) : '';
    pass();
    if (now !== shownAs) {
      shownAs = now;
      begin(false);
    }
    place();
    if (active !== before) document.dispatchEvent(new CustomEvent('ytc-group-changed'));
    tell();
  }

  function choose(id) {
    store(id);
    follow();
  }

  // ---- the row of buttons ----

  let bar = null;
  let foot = null;
  let line = null;
  let more = null;
  let drawn = '';

  function draw() {
    const names = JSON.stringify(groups.list.map((g) => [g.id, g.name]));
    if (!bar) {
      bar = el('div', BAR);
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'Subscription groups');
    }
    if (names !== drawn) {
      drawn = names;
      bar.textContent = '';
      if (groups.list.length) {
        for (const { id, name } of [{ id: '', name: 'All' }, ...groups.list]) {
          const button = el('button', '', name);
          button.type = 'button';
          button.title = name;
          button.dataset.group = id;
          button.addEventListener('click', (event) => {
            if (event.isTrusted) choose(id); // a real click, not one a script on the page made
          });
          bar.appendChild(button);
        }
      } else {
        bar.appendChild(el('span', '', 'Put your channels into groups to see one group at a time here.'));
      }
      const edit = el('a', '', 'Edit groups');
      edit.href = EDIT_URL;
      bar.appendChild(edit);
    }
    for (const button of bar.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.group === active));
    if (!foot) {
      foot = el('div', FOOT);
      foot.hidden = true;
      line = el('div');
      line.setAttribute('role', 'status');
      more = el('button', '', 'Load more');
      more.type = 'button';
      more.addEventListener('click', (event) => {
        if (!event.isTrusted || more.getAttribute('aria-disabled') === 'true') return;
        begin(true);
        check();
      });
      foot.append(line, more);
    }
  }

  let grid = null; // the feed's grid the row stands above
  let tries = 0;
  let again = 0;

  function clear() {
    clearTimeout(settling);
    clearTimeout(stuck);
    around.disconnect();
    inside.disconnect();
    watched = null;
    grid = null;
    root.removeAttribute(HOLD);
    for (const old of document.querySelectorAll(`.${BAR},.${FOOT}`)) old.remove();
  }

  const beside = (a, b) => a.parentElement === b.parentElement && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  // Put the row and the line under the videos where they belong, or take them away.
  function place() {
    clearTimeout(again);
    if (!on || !groups) {
      if (grid || bar) clear();
      const style = document.getElementById(STYLE);
      if (!on && style) style.remove();
      return;
    }
    if (!onFeed()) {
      // The feed's page is kept in the background for Back, and the row with it. Only the
      // grid of Shorts of the subscriptions may use the same element under the same label.
      if (bar && location.pathname.startsWith(`${FEED}/`)) clear();
      return;
    }
    const found = document.querySelector(GRID);
    if (!found) { // not built yet (signed out it never is)
      if (tries > 0) { tries -= 1; again = setTimeout(safely(place), 250); }
      return;
    }
    if (!document.getElementById(STYLE)) {
      const style = el('style');
      style.id = STYLE;
      style.textContent = CSS;
      root.appendChild(style);
    }
    draw();
    // One row only: any other is from a copy of this script that the extension left behind.
    for (const old of document.querySelectorAll(`.${BAR},.${FOOT}`)) if (old !== bar && old !== foot) old.remove();
    // (something else of this extension may stand between the videos and these two)
    if (!beside(bar, found)) found.before(bar);
    if (!beside(found, foot)) found.after(foot);
    if (found !== grid) {
      grid = found;
      around.disconnect();
      around.observe(grid.parentElement, { childList: true });
    }
    watchInside();
    check();
  }

  // YouTube may build the page anew around the row.
  const around = new MutationObserver(() => {
    if (!grid || !grid.isConnected || !bar.isConnected || !foot.isConnected) { tries = 40; safely(place)(); }
  });

  // ---- one batch at a time ----

  let watched = null; // the grid's list of cards, watched while a group is chosen
  let batches = 0; // loaded since the group was chosen or "Load more" was pressed
  let base = 0; // height of the feed at that moment
  let byButton = false;
  let open = false; // YouTube may load a batch now
  let ended = false; // this round of loading is over
  let inView = []; // the group's videos that show
  let settling = 0;
  let stuck = 0;
  let total = 0;
  let first = '';

  function begin(button) {
    batches = 0;
    byButton = button;
    ended = false;
    base = button && watched ? watched.offsetHeight : 0;
  }

  function hold(yes) {
    open = !yes;
    root.toggleAttribute(HOLD, yes);
  }

  function watchInside() {
    const contents = active ? grid.querySelector(':scope>#contents') : null;
    if (contents === watched) return;
    inside.disconnect();
    watched = contents;
    if (watched) inside.observe(watched, { childList: true });
  }

  const inside = new MutationObserver((records) => {
    // Runs before the browser draws the new cards, so the new "load more" element is
    // hidden before YouTube can find it in view.
    if (open && records.some((r) => Array.from(r.addedNodes).some((n) => n.localName === 'ytd-rich-item-renderer'))) {
      batches += 1;
      hold(true);
    }
    settle();
  });

  function settle() {
    clearTimeout(settling);
    settling = setTimeout(safely(check), SETTLE_MS);
  }

  const plural = (n) => `${n} ${n === 1 ? 'video' : 'videos'}`;

  // Look at what is there and decide: one more batch, or stop.
  function check() {
    clearTimeout(settling);
    clearTimeout(stuck);
    if (!on || !foot) return;
    const group = groupOf(active);
    if (!group || !watched) {
      root.removeAttribute(HOLD);
      open = false;
      inView = [];
      foot.hidden = true;
      return;
    }
    if (!onFeed() || !watched.getClientRects().length) return; // in the background
    const cards = Array.from(watched.children).filter((c) => c.localName === 'ytd-rich-item-renderer' && !c.querySelector(AD));
    // Another feed in the same elements (opened anew): it gets its own batches.
    const link = cards[0] && cards[0].querySelector('a[href]');
    const firstNow = link ? link.getAttribute('href') : '';
    if (cards.length < total || (first && firstNow && firstNow !== first)) begin(false);
    total = cards.length;
    first = firstNow;

    inView = cards.filter((c) => !c.hasAttribute('ytc-offgroup') && c.getClientRects().length);
    const shown = inView.length;
    const next = watched.querySelector(':scope>ytd-continuation-item-renderer');
    ended = !next || !group.channels.length || batches >= MAX_BATCHES || watched.offsetHeight - base >= SCREENS * window.innerHeight;
    hold(ended);
    if (open) stuck = setTimeout(safely(giveUp), STUCK_MS);

    const text = !group.channels.length ? 'This group has no channels yet.'
      : `${shown ? `Showing ${plural(shown)} of this group from` : 'No videos of this group in'} the last ${total} loaded.${next ? '' : ' There are no more to load.'}`;
    if (line.textContent !== text) line.textContent = text;
    more.hidden = !group.channels.length || !next || (open && !byButton);
    more.textContent = open ? 'Loading…' : 'Load more';
    more.setAttribute('aria-disabled', String(open));
    foot.hidden = false;
    tell();
  }

  // YouTube was let load and nothing came. Below the window's edge that is as it should be
  // (it loads when the user scrolls there); in view, the button offers another try.
  function giveUp() {
    if (!onFeed()) return; // looked at again when the feed is back
    const next = watched && watched.querySelector(':scope>ytd-continuation-item-renderer');
    const at = next && next.getBoundingClientRect();
    if (!at || document.hidden || at.top > window.innerHeight || at.bottom < 0) {
      stuck = setTimeout(safely(giveUp), STUCK_MS);
      return;
    }
    batches = MAX_BATCHES;
    check();
  }

  // ---- for groups-feed.js ----

  const listeners = new Set();
  let told = '';
  const viewed = () => (on && onFeed() && groupOf(active) ? active : '');
  function videoIds() {
    if (!viewed()) return [];
    return inView.map((card) => {
      const link = card.querySelector('a[href*="/watch?"],a[href^="/shorts/"]');
      const found = link && /(?:[?&]v=|\/shorts\/)([\w-]{11})/.exec(link.getAttribute('href'));
      return found ? found[1] : '';
    }).filter(Boolean);
  }
  YTC.groupView = {
    get id() { return viewed(); }, // the group showing on the Subscriptions feed, "" for none
    get shown() { return viewed() ? inView.length : 0; }, // how many videos of it show
    get stopped() { return !!viewed() && ended; }, // the loading above is over for now
    videoIds,
    onChange(fn) { listeners.add(fn); }, // called after any change of these
  };
  function tell() {
    const view = YTC.groupView;
    const now = JSON.stringify([view.id, view.shown, view.stopped, view.videoIds()]);
    if (now === told) return;
    told = now;
    for (const fn of listeners) safely(fn)();
  }

  // ---- when to look ----

  function safely(fn) {
    return (...args) => {
      try {
        return fn(...args);
      } catch (error) {
        console.error('YT Customizer (groups):', error);
        return undefined;
      }
    };
  }

  const arrive = safely(() => {
    if (!on) return;
    if (!groups) { read(); return; }
    tries = 40;
    follow();
    if (onFeed() && watched) settle();
  });

  const take = safely((g) => { groups = g; tries = 40; follow(); });
  function read() {
    YTC.loadGroups().then(take, (error) => console.error('YT Customizer (groups):', error));
  }

  const switched = safely((settings) => {
    const next = !!(settings.groups && settings.groups.on);
    if (next === on) return;
    on = next;
    if (on) read();
    else follow();
  });

  let openedAt = -1;
  document.addEventListener('ytc-group-open', safely(() => {
    openedAt = performance.now();
    if (on) follow();
  }));

  // YouTube's own links to Subscriptions (side panel, logo) show all videos again. A group
  // opened from the side panel may go through such a link too: that one stays, whichever of
  // the two scripts hears of the click first.
  window.addEventListener('click', safely((event) => {
    if (!on || !active || !event.isTrusted || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (openedAt >= event.timeStamp) return;
    const link = event.target instanceof Element && event.target.closest('a[href]');
    if (!link || link.origin !== location.origin || link.pathname.replace(/\/$/, '') !== FEED) return;
    choose('');
  }), true);

  YTC.load().then(switched);
  YTC.onChange(switched);
  YTC.onGroupsChange((g) => { if (on) take(g); });
  document.addEventListener('yt-navigate-finish', arrive);
  document.addEventListener('yt-page-data-updated', arrive);
})();
