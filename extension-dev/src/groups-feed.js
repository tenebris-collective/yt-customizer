// Subscription groups (see cleanGroups in settings.js): "More from this group".
//
// groups-bar.js filters YouTube's own Subscriptions page to one group. A group of quiet
// channels then shows few videos, because YouTube's page only reaches back so far. This
// part fills such a page up: under the filtered videos it adds a section with the newest
// videos of the group's channels, read from the public feeds YouTube offers for every
// channel (the kind a news reader uses).
//
// These are the only requests the extension makes itself, so they are kept small:
//  - none at all unless the user switched it on (groups.feeds), the Subscriptions page is
//    showing, a group is picked, and the group has fewer than ENOUGH videos there;
//  - without cookies and without saying which page asks, so YouTube is not told who it is;
//  - at most AT_ONCE at a time and CHANNELS_AT_A_TIME channels for one opening of a group;
//  - an answer is kept for KEEP_MS in this page's memory, nowhere else;
//  - when YouTube refuses or does not answer, it waits, longer each time, then gives up.
//
// What a feed says is treated as untrusted: ids are checked, addresses are built here from
// the checked ids, and text only ever gets on the page as text.
//
// groups-bar.js tells what is showing through YTC.groupView:
//   { id, shown, stopped, videoIds(), onChange(fn) }
(() => {
  'use strict';

  const { YTC } = globalThis;
  if (!YTC) return;

  const ENOUGH = 12; // a group with this many videos on YouTube's own page is left alone
  const AT_ONCE = 4;
  const CHANNELS_AT_A_TIME = 60;
  const CARDS_AT_A_TIME = 24; // (made up to full rows)
  const KEEP_MS = 30 * 60000;
  const ANSWER_MS = 12000; // how long to wait for one answer
  const FIRST_LOOK_MS = 3000; // with slow answers: when to show what there is so far
  // YouTube's feeds are not dependable: on 2026-12-22 more than half of all requests got a
  // 503 ("unavailable") while the same address answered seconds later. So a channel whose
  // feed fails is tried again after the others, after these pauses, each time with the
  // other one of its two feeds: often one of them answers while the other does not.
  const AGAIN_MS = [1500, 4000, 8000, 15000];
  const BAD_IN_A_ROW = 10; // so many failures and no answer in between: stop asking for a while
  const WAIT_MS = [60000, 5 * 60000, 15 * 60000]; // how long, the first, second and third time
  const FEED_MAX = 1000000; // signs; a real feed has some 40,000

  const ID = 'ytc-group-feed';
  const VIDEO_ID = /^[\w-]{11}$/;
  const CHANNEL_ID = /^UC[\w-]{22}$/;
  const BROWSE = 'ytd-browse[page-subtype="subscriptions"]';

  let settings = null;
  let lists = YTC.cleanLists(null);
  let run = null; // the group being filled up now (see begin)

  // ---- reading a feed ----

  const kept = new Map(); // channel id -> { at, videos }
  let restUntil = 0; // no request before this moment
  let rests = 0; // how often in a row it had to wait

  const child = (el, name) => Array.from(el.children).find((c) => c.localName === name) || null;
  const textOf = (el, max) => (el ? el.textContent.replace(/\s+/g, ' ').trim().slice(0, max) : '');

  // The videos of one feed, or null if this is not a feed.
  function parse(xml, channelId) {
    if (xml.length > FEED_MAX) return null;
    const feed = new DOMParser().parseFromString(xml, 'text/xml').documentElement;
    if (!feed || feed.localName !== 'feed' || feed.getElementsByTagName('parsererror').length) return null;
    const videos = [];
    for (const entry of feed.children) {
      if (entry.localName !== 'entry') continue;
      const id = textOf(child(entry, 'videoId'), 20);
      const title = textOf(child(entry, 'title'), 300);
      const published = Date.parse(textOf(child(entry, 'published'), 40));
      const link = child(entry, 'link');
      if (!VIDEO_ID.test(id) || !title || !Number.isFinite(published)) continue;
      if (link && /\/shorts\//.test(link.getAttribute('href') || '')) continue;
      // A premiere that has not started is in the feed like any video. Nothing says so but
      // that nobody has seen it yet. (A video put up a minute ago waits with it.)
      const statistics = entry.getElementsByTagNameNS('*', 'statistics')[0];
      const views = Number(statistics && statistics.getAttribute('views'));
      if (!Number.isSafeInteger(views) || views < 1 || published > Date.now()) continue;
      const by = textOf(child(entry, 'channelId'), 40);
      const author = child(entry, 'author');
      videos.push({ id, title, published, views, channel: CHANNEL_ID.test(by) ? by : channelId, name: textOf(author && child(author, 'name'), 120) });
    }
    return videos;
  }

  // One request. Gives the text, or null for "there is no such feed"; anything else throws.
  async function ask(query, signal) {
    const mine = new AbortController();
    const stop = () => mine.abort();
    signal.addEventListener('abort', stop);
    if (signal.aborted) stop();
    const timer = setTimeout(stop, ANSWER_MS);
    try {
      const answer = await fetch(`https://www.youtube.com/feeds/videos.xml?${query}`, {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: mine.signal,
      });
      if (answer.status === 404) return null;
      if (!answer.ok) throw Object.assign(new Error(`feed: ${answer.status}`), { tooMany: answer.status === 429 });
      return await answer.text();
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
    }
  }

  // The newest videos of a channel. "UULF..." is YouTube's own list of a channel's full
  // videos, without Shorts; a channel that has no such list is asked for by its id. That
  // other feed is also every second try (`other`) when the first did not answer.
  async function videosOf(channelId, other, signal) {
    const had = kept.get(channelId);
    if (had && Date.now() - had.at < KEEP_MS) return had.videos;
    let xml = other ? null : await ask(`playlist_id=UULF${channelId.slice(2)}`, signal);
    if (xml === null && !signal.aborted) xml = await ask(`channel_id=${channelId}`, signal);
    const videos = xml === null ? [] : parse(xml, channelId);
    if (!videos) throw new Error('feed: not a feed');
    kept.set(channelId, { at: Date.now(), videos });
    return videos;
  }

  // ---- filling up one group ----

  // A new run for a group. `due` counts the channels asked for or about to be (the button
  // for more raises it), `todo` holds those still to ask, `failed` those given up on.
  function begin(id) {
    const now = {
      id, stop: new AbortController(), channels: null, due: 0, todo: [], failed: [], busy: false, look: false,
      videos: new Map(), cards: CARDS_AT_A_TIME, timers: new Set(), gaveUp: false,
    };
    run = now;
    YTC.loadGroups().then((groups) => {
      if (run !== now) return;
      const group = groups.list.find((g) => g.id === id);
      now.channels = group ? group.channels : [];
      // What was read a short while ago needs no request, so it shows even while waiting.
      for (const [channel, { at }] of kept) if (Date.now() - at >= KEEP_MS) kept.delete(channel);
      for (const c of now.channels.slice(0, CHANNELS_AT_A_TIME)) for (const v of (kept.get(c.id) || { videos: [] }).videos) now.videos.set(v.id, v);
      return more(now);
    }).catch((error) => {
      if (run !== now) return;
      console.error('YT Customizer (group feeds):', error);
      end();
    });
  }

  function end() {
    if (!run) return;
    run.stop.abort();
    for (const timer of run.timers) clearTimeout(timer);
    run = null;
    clear();
  }

  function later(now, fn, ms) {
    const timer = setTimeout(() => {
      now.timers.delete(timer);
      if (run === now) fn();
    }, ms);
    now.timers.add(timer);
    return timer;
  }

  // The next channels, and those that failed before.
  function more(now) {
    if (now.busy) return undefined;
    const next = now.channels.slice(now.due, now.due + CHANNELS_AT_A_TIME);
    now.due += next.length;
    now.todo = [...now.failed, ...next];
    now.failed = [];
    return work(now);
  }

  // Ask for the channels in now.todo, AT_ONCE at a time.
  async function work(now) {
    if (now.busy || run !== now) return;
    now.busy = true;
    now.look = now.videos.size > 0;
    if (!now.look) later(now, () => { now.look = true; draw(); }, FIRST_LOOK_MS);
    draw();
    let badInARow = 0;
    let resting = Date.now() < restUntil;
    for (let round = 0; now.todo.length && !resting; round += 1) {
      const again = [];
      // (The other feed has live streams among the videos and cannot tell them apart.)
      const other = round % 2 === 1 && !settings.hide.includes('subsLive');
      const worker = async () => {
        while (run === now && !resting && now.todo.length) {
          if (wanted() !== now.id) { update(); return; } // the page or the group changed meanwhile
          const channel = now.todo.shift();
          if (!CHANNEL_ID.test(channel.id) || channelBlocked(channel.id, channel.name)) continue;
          try {
            const videos = await videosOf(channel.id, other, now.stop.signal);
            if (run !== now) return;
            badInARow = 0;
            rests = 0;
            for (const v of videos) if (!now.videos.has(v.id)) now.videos.set(v.id, v);
          } catch (error) {
            if (run !== now) return;
            again.push(channel);
            badInARow += 1;
            if (!resting && (error.tooMany || badInARow >= BAD_IN_A_ROW)) {
              resting = true;
              restUntil = Date.now() + WAIT_MS[Math.min(rests, WAIT_MS.length - 1)];
              rests += 1;
            }
          }
          if (now.look) draw();
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
      if (run !== now) return;
      if (resting) {
        now.todo = [...again, ...now.todo];
      } else if (round >= AGAIN_MS.length) {
        now.failed = again;
      } else if (again.length) {
        now.todo = again;
        now.look = true;
        draw();
        await new Promise((go) => { later(now, go, AGAIN_MS[round]); });
      }
    }
    now.busy = false;
    now.look = true;
    if (resting) {
      if (rests <= WAIT_MS.length) later(now, () => work(now), Math.max(0, restUntil - Date.now()) + 500);
      else now.gaveUp = true;
    }
    draw();
  }

  // ---- what must not show ----

  // The same rule as on YouTube's own cards (page-cards.js): a channel on the list that is
  // known by its id or handle is never matched by its name. A feed does not say the
  // handle; the group does.
  function channelBlocked(id, name) {
    const mine = run && run.channels && run.channels.find((c) => c.id === id);
    const handle = mine ? mine.handle : '';
    const names = [name, mine && mine.name].filter(Boolean).map((n) => n.toLowerCase());
    return lists.channels.some((c) => (c.id && c.id === id) || (c.handle && c.handle === handle)
      || (!c.id && !c.handle && names.includes(c.name.toLowerCase())));
  }

  // The videos that are on YouTube's part of the page. Those that a setting hides there
  // (watched, blocked...) count too: they must not come back down here.
  function onPage(grid) {
    const ids = new Set();
    try { for (const id of YTC.groupView.videoIds()) ids.add(id); } catch { /* then the page alone */ }
    for (const a of grid.querySelectorAll('a[href*="/watch?v="]')) {
      const m = /[?&]v=([\w-]{11})/.exec(a.getAttribute('href'));
      if (m) ids.add(m[1]);
    }
    return ids;
  }

  function videosToShow(grid) {
    const there = onPage(grid);
    const blocked = new Map();
    const isBlocked = (v) => {
      if (!blocked.has(v.channel)) blocked.set(v.channel, channelBlocked(v.channel, v.name));
      if (blocked.get(v.channel)) return true;
      const title = v.title.toLowerCase();
      return lists.words.some((word) => title.includes(word));
    };
    return Array.from(run.videos.values()).filter((v) => !there.has(v.id) && !isBlocked(v)).sort((a, b) => b.published - a.published);
  }

  // ---- the section ----

  const INK = 'var(--yt-sys-color-baseline--text-primary,var(--yt-spec-text-primary,#0f0f0f))';
  const INK2 = 'var(--yt-sys-color-baseline--text-secondary,var(--yt-spec-text-secondary,#606060))';
  const CSS = `
#${ID}{display:block;box-sizing:border-box;width:100%;padding:0 var(--g-right,24px) 48px var(--g-left,24px);color:${INK};font-family:Roboto,Arial,sans-serif}
html[dark] #${ID}{color:var(--yt-sys-color-baseline--text-primary,var(--yt-spec-text-primary,#f1f1f1))}
#${ID} h2{margin:0;padding:24px 0 20px;border-top:1px solid rgba(128,128,128,.3);font-size:2rem;line-height:2.8rem;font-weight:700}
#${ID} .g-list{display:grid;grid-template-columns:repeat(var(--g-n,4),minmax(0,1fr));gap:var(--g-down,32px) var(--g-gap,16px)}
#${ID} .g-card{min-width:0}
#${ID} .g-pic{display:block;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background:rgba(128,128,128,.2)}
#${ID} .g-pic img{display:block;width:100%;height:100%;object-fit:cover}
#${ID} h3{margin:12px 24px 4px 0;font-size:1.6rem;line-height:2.2rem;font-weight:500}
#${ID} h3 a{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;color:inherit;text-decoration:none}
#${ID} .g-meta{font-size:1.4rem;line-height:2rem;color:${INK2};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
html[dark] #${ID} .g-meta,html[dark] #${ID} .g-note{color:var(--yt-sys-color-baseline--text-secondary,var(--yt-spec-text-secondary,#aaa))}
#${ID} .g-meta a{color:inherit;text-decoration:none}
#${ID} .g-meta a:hover{color:${INK}}
html[dark] #${ID} .g-meta a:hover{color:#f1f1f1}
#${ID} .g-note{margin:0;padding:16px 0 0;font-size:1.4rem;line-height:2rem;color:${INK2}}
#${ID} .g-list:empty+.g-note{padding-top:0}
#${ID} .g-more{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;padding-top:32px}
#${ID} .g-more button{height:36px;padding:0 16px;border:0;border-radius:18px;background:rgba(128,128,128,.18);color:inherit;font:500 1.4rem/3.6rem Roboto,Arial,sans-serif;cursor:pointer}
#${ID} .g-more button:hover{background:rgba(128,128,128,.32)}
#${ID} a:focus-visible,#${ID} button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
#${ID} [hidden]{display:none !important}
`;

  let box = null; // { section, list, note, videos, channels }: the section and its parts
  const cards = new Map(); // video id -> its card on the page
  let grid = null; // YouTube's grid the section stands under

  const make = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };

  function build() {
    const section = make('section');
    section.id = ID;
    section.setAttribute('aria-label', 'More from this group');
    const list = make('div', 'g-list');
    const note = make('p', 'g-note');
    note.setAttribute('role', 'status');
    const buttons = make('div', 'g-more');
    const button = (fn) => {
      const b = make('button');
      b.type = 'button';
      b.addEventListener('click', (event) => {
        if (event.isTrusted && run) fn();
      });
      buttons.append(b);
      return b;
    };
    const videos = button(() => { run.cards += CARDS_AT_A_TIME; draw(); });
    const channels = button(() => more(run));
    videos.textContent = 'Show more videos';
    section.append(make('style', '', CSS), make('h2', '', 'More from this group'), list, note, buttons);
    return { section, list, note, videos, channels };
  }

  // What the picture is taken from, best first. "hq720_2" and "hq2" are frames from the
  // video itself (settings.calm.thumbsSubs, as page-cards.js does it on YouTube's cards).
  // Where YouTube does not have one, it sends a grey picture 120 pixels wide.
  const pictures = () => (settings.calm.thumbsSubs ? ['hq720_2', 'hq2', 'hq720', 'mqdefault'] : ['hq720', 'mqdefault']);
  function setPicture(img, id) {
    const names = pictures();
    const key = names.join();
    if (img.dataset.from === key) return;
    img.dataset.from = key;
    let i = 0;
    const next = () => { i += 1; if (i < names.length) show(); };
    const show = () => { img.src = `https://i.ytimg.com/vi/${id}/${names[i]}.jpg`; };
    img.onerror = next;
    img.onload = () => { if (img.naturalWidth <= 120) next(); };
    show();
  }

  // In YouTube's own words and roundings: "1.2M views", "13 days ago", "2 weeks ago".
  const COMPACT = new Intl.NumberFormat('en', { notation: 'compact', roundingMode: 'trunc' });
  const viewsText = (n) => (n === 1 ? '1 view' : `${COMPACT.format(n)} views`);
  function ageText(published) {
    const minutes = Math.max(1, Math.floor((Date.now() - published) / 60000));
    const days = Math.floor(minutes / 1440);
    const [n, unit] = minutes < 60 ? [minutes, 'minute']
      : days < 1 ? [Math.floor(minutes / 60), 'hour']
        : days < 14 ? [days, 'day']
          : days < 30 ? [Math.floor(days / 7), 'week']
            : days < 365 ? [Math.min(11, Math.floor(days / 30)), 'month'] : [Math.floor(days / 365), 'year'];
    return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  }

  function cardOf(v) {
    let card = cards.get(v.id);
    if (!card) {
      const watch = `/watch?v=${v.id}`;
      card = make('div', 'g-card');
      const picture = make('a', 'g-pic');
      picture.href = watch;
      picture.tabIndex = -1; // (the title is the same link)
      picture.setAttribute('aria-hidden', 'true');
      const img = make('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      picture.append(img);
      const heading = make('h3');
      const title = make('a', '', v.title);
      title.href = watch;
      title.title = v.title;
      heading.append(title);
      const by = make('div', 'g-meta');
      const channel = make('a', '', v.name || 'Channel');
      channel.href = `/channel/${v.channel}`;
      by.append(channel);
      card.append(picture, heading, by, make('div', 'g-meta', `${viewsText(v.views)} • ${ageText(v.published)}`));
      cards.set(v.id, card);
    }
    setPicture(card.querySelector('img'), v.id);
    return card;
  }

  function findGrid() {
    const pages = Array.from(document.querySelectorAll(BROWSE));
    const page = pages.find((p) => !p.hasAttribute('hidden'));
    return page ? page.querySelector('ytd-rich-grid-renderer:not([is-shorts-grid])') : null;
  }

  // As many in a row as YouTube's grid has (it knows the user's number too, see page.js),
  // with its spaces.
  let columns = 4;
  function measure() {
    if (!box || !grid) return;
    const style = getComputedStyle(grid);
    const px = (name, fallback) => {
      const n = parseFloat(style.getPropertyValue(name));
      return Number.isFinite(n) && n >= 0 && n <= 100 ? n : fallback;
    };
    const n = parseInt(style.getPropertyValue('--ytd-rich-grid-items-per-row'), 10);
    columns = n >= 1 && n <= 24 ? n : 4;
    const gap = px('--ytd-rich-grid-item-margin', 16);
    // Where a row of YouTube's begins and ends: seen on a card that shows (the first of a
    // row, and as wide as all are); without one, by the numbers the page is laid out with.
    const whole = box.section.getBoundingClientRect();
    const seen = Array.from(grid.querySelectorAll(':scope>#contents>ytd-rich-item-renderer')).slice(0, 200)
      .map((card) => card.getBoundingClientRect()).filter((r) => r.width > 0);
    const contents = grid.querySelector(':scope>#contents');
    const across = contents && contents.getBoundingClientRect();
    let left = px('--ytd-rich-grid-gutter-margin', 24) + (across && across.width ? across.left - whole.left : 0);
    let right = left;
    if (seen.length) {
      const first = Math.min(...seen.map((r) => r.left));
      left = first - whole.left;
      const row = seen.filter((r) => Math.abs(r.top - seen[0].top) < 2);
      right = whole.right - (row.length === columns ? Math.max(...row.map((r) => r.right))
        : first + columns * Math.min(...seen.map((r) => r.width)) + (columns - 1) * gap);
      if (left < 0 || right < 0) left = right = Math.max(0, left);
    }
    const set = (name, value) => { if (box.section.style.getPropertyValue(name) !== value) box.section.style.setProperty(name, value); };
    set('--g-n', String(columns));
    set('--g-gap', `${gap}px`);
    set('--g-down', `${px('--ytd-rich-grid-row-margin', 32)}px`);
    set('--g-left', `${left.toFixed(1)}px`);
    set('--g-right', `${right.toFixed(1)}px`);
  }

  // The section is the grid's neighbour, never inside it: YouTube only redraws what is in
  // the grid. Should the page be rebuilt around it, it is put back (there is one element,
  // so it cannot double).
  const placed = new MutationObserver(() => update());
  const sized = new ResizeObserver(() => { const had = columns; measure(); if (columns !== had) draw(); });
  function place() {
    const found = findGrid();
    if (!found || !found.parentNode) return false;
    if (!box) box = build();
    const { section } = box;
    // Under the grid, and under what groups-bar.js has put there ("Load more").
    let above = found;
    for (let el = found.nextElementSibling; el; el = el.nextElementSibling) {
      if (el !== section && Array.from(el.classList).some((c) => c.startsWith('ytc-'))) above = el;
    }
    const under = section.parentNode === found.parentNode && (above.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!under) above.after(section);
    if (grid !== found) {
      grid = found;
      placed.disconnect();
      sized.disconnect();
      placed.observe(found.parentNode, { childList: true });
      sized.observe(found);
    }
    measure();
    return true;
  }

  function clear() {
    placed.disconnect();
    sized.disconnect();
    grid = null;
    cards.clear();
    if (box) box.section.remove();
    box = null;
  }

  function noteText(nothing) {
    if (run.busy) return 'Looking for more videos…';
    if (run.gaveUp) return 'YouTube does not answer right now. Try again later.';
    if (Date.now() < restUntil) {
      const minutes = Math.max(1, Math.round((restUntil - Date.now()) / 60000));
      return `YouTube does not answer right now. Trying again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`;
    }
    const lost = run.failed.length;
    if (lost) return `${lost === 1 ? '1 channel' : `${lost} channels`} could not be read: YouTube’s public lists do not answer right now. Try again later.`;
    return nothing ? 'No more videos found.' : '';
  }

  function draw() {
    if (!run || !run.channels || !place()) return;
    const videos = run.look ? videosToShow(grid) : [];
    // full rows, while there is more to show
    const most = Math.ceil(run.cards / columns) * columns;
    const showing = videos.slice(0, most).map(cardOf);
    const { list } = box;
    showing.forEach((card, i) => { if (list.children[i] !== card) list.insertBefore(card, list.children[i] || null); });
    while (list.children.length > showing.length) list.lastElementChild.remove();
    const note = noteText(!videos.length);
    if (box.note.textContent !== note) box.note.textContent = note;
    box.note.hidden = !note;
    box.videos.hidden = videos.length <= most;
    const waits = run.busy || run.todo.length > 0;
    const left = Math.min(CHANNELS_AT_A_TIME, run.channels.length - run.due);
    box.channels.hidden = waits || (left <= 0 && !run.failed.length);
    box.channels.textContent = left <= 0 ? 'Try again' : left === 1 ? 'Check 1 more channel' : `Check ${left} more channels`;
    box.channels.parentNode.hidden = box.videos.hidden && box.channels.hidden;
  }

  // YouTube's page changes in bursts: one look after each is enough.
  let drawing = 0;
  function drawSoon() {
    if (drawing) return;
    drawing = setTimeout(() => {
      drawing = 0;
      if (run && run.id !== wanted()) end();
      else draw();
    }, 60);
  }

  // ---- when ----

  // The group to fill up, or "".
  function wanted() {
    const view = YTC.groupView;
    if (!settings || !settings.groups.on || !settings.groups.feeds || !view || typeof view.id !== 'string') return '';
    return /^\/feed\/subscriptions\/?$/.test(location.pathname) ? view.id : '';
  }

  let heard = null; // the groupView that calls update()
  function listen() {
    const view = YTC.groupView;
    if (!view || view === heard || typeof view.onChange !== 'function') return;
    heard = view;
    view.onChange(update);
  }

  // Look at how things are and start, go on or stop. Safe to call at any time.
  function update() {
    try {
      listen();
      const id = wanted();
      if (run && run.id !== id) end();
      if (!id) return;
      // Once there, the section stays while the group does, also when "load more" brings
      // YouTube's part over the number: it only gives up the videos that showed up there.
      if (run) drawSoon();
      else if (YTC.groupView.stopped === true && YTC.groupView.shown < ENOUGH) begin(id);
    } catch (error) {
      console.error('YT Customizer (group feeds):', error);
      end();
    }
  }

  YTC.onChange((s) => { settings = s; update(); });
  YTC.onListsChange((l) => { lists = l; update(); });
  YTC.onGroupsChange((groups) => {
    // Other channels in the group that is showing: start over (what was read is kept).
    const group = run && run.channels && groups.list.find((g) => g.id === run.id);
    const ids = (channels) => channels.map((c) => c.id).sort().join();
    if (run && run.channels && (!group || ids(group.channels) !== ids(run.channels))) end();
    update();
  });
  document.addEventListener('yt-navigate-finish', update);
  document.addEventListener('yt-page-data-updated', update);
  window.addEventListener('popstate', update);
  Promise.all([YTC.load(), YTC.loadLists()]).then(([s, l]) => {
    settings = s;
    lists = l;
    update();
  });
})();
