// Page script (runs inside YouTube's own JavaScript world).
//
// Reads what each video card on the page is about, from the data YouTube itself gave the
// card (a Short in a shelf of Shorts is one too), and writes the answer on the card as
// marks that the style rules in content.js go by:
//   ytc-watched   the user has watched at least the set share of it
//   ytc-live      it is live now          ytc-upcoming   it has not started yet
//   ytc-members   it is for channel members only         ytc-short   it is a Short
//   ytc-blocked   its channel is on the block list, or its title has a blocked word
//   ytc-offgroup  (Subscriptions feed, while a subscription group is chosen) it is known to
//                 be from channels outside the group
// Nothing is hidden here; a mark by itself changes nothing on the page.
//
// With "calm" switched on it also changes what a card shows: a title written in capitals
// is shown in normal case, and the picture is replaced by a frame from the video itself
// (YouTube makes three of those for every video). Both can be switched back at any time.
//
// Settings and lists arrive from content.js in the data-ytc-settings and data-ytc-lists
// attributes of <html>, the chosen group's channels from groups-bar.js in data-ytc-groups.
//
// Everything here depends on the inside of YouTube's pages as they were in 2026-12. A card
// whose data is not as expected gets no marks and is left exactly as YouTube made it.
(() => {
  'use strict';

  if (window.__ytcCardsScript) return;
  window.__ytcCardsScript = true;

  const root = document.documentElement;

  let watchedFrom = 80;
  let calmTitles = false;
  let calmThumbs = false; // real frames as pictures, on every page but Subscriptions
  let calmThumbsSubs = false; // the same on the Subscriptions page
  // The block list, ready for looking up. byName holds only the channels the list knows
  // by name alone: two channels can share a name, so a channel known by id or handle is
  // never matched by its name.
  let blockIds = new Set();
  let blockHandles = new Set();
  let blockNames = new Set();
  let blockWords = [];
  let unfinished = false; // some channel on the list is not known by id, handle and name yet
  let round = 0; // goes up whenever settings or lists change: every card is looked at again
  // Calm was switched off a moment ago: the next look at all cards puts back what it changed.
  let undoTitles = false;
  let undoThumbs = false;
  // The chosen subscription group: { ids, handles, allHandles }, or null for none.
  let group = null;
  let undoGroup = false; // it was switched off a moment ago: the marks go

  function readJson(name) {
    try {
      const raw = root.getAttribute(name);
      return (raw && JSON.parse(raw)) || {};
    } catch {
      return {};
    }
  }

  function readSettings() {
    const s = readJson('data-ytc-settings');
    const from = Number(s.watched && s.watched.from);
    watchedFrom = from >= 1 && from <= 100 ? from : 80;
    if (calmTitles && !(s.calm && s.calm.titles)) undoTitles = true;
    if ((calmThumbs && !(s.calm && s.calm.thumbs)) || (calmThumbsSubs && !(s.calm && s.calm.thumbsSubs))) undoThumbs = true;
    calmTitles = !!(s.calm && s.calm.titles);
    calmThumbs = !!(s.calm && s.calm.thumbs);
    calmThumbsSubs = !!(s.calm && s.calm.thumbsSubs);
    round += 1;
  }

  function readLists() {
    const l = readJson('data-ytc-lists');
    const channels = Array.isArray(l.channels) ? l.channels : [];
    blockIds = new Set(channels.map((c) => c.id).filter(Boolean));
    blockHandles = new Set(channels.map((c) => c.handle).filter(Boolean));
    blockNames = new Set(channels.filter((c) => !c.id && !c.handle && c.name).map((c) => c.name.toLowerCase()));
    blockWords = (Array.isArray(l.words) ? l.words : []).filter((w) => typeof w === 'string' && w);
    unfinished = channels.some((c) => !c.id || !c.handle || !c.name);
    // The list is another one now: what it still lacks may be told again (a Short is
    // known by its channel's id alone, so an entry typed again as a name needs it).
    told.clear();
    round += 1;
  }

  function readGroup() {
    const had = !!group;
    group = null;
    if (root.hasAttribute('data-ytc-groups')) {
      const { channels } = readJson('data-ytc-groups');
      if (Array.isArray(channels)) {
        group = {
          ids: new Set(channels.map((c) => c.id).filter(Boolean)),
          handles: new Set(channels.map((c) => c.handle).filter(Boolean)),
          allHandles: channels.every((c) => c.handle),
        };
      }
    }
    undoGroup = had && !group;
  }

  // ---- reading a card ----

  // The data YouTube gave an element: newer components keep it behind rawProps, older ones
  // on their controller.
  function dataOf(el) {
    try {
      if (el.rawProps && typeof el.rawProps.data === 'function') {
        const d = el.rawProps.data();
        if (d) return d;
      }
      const ctrl = el.polymerController || el;
      return ctrl.data || null;
    } catch {
      return null;
    }
  }

  const str = (x) => (typeof x === 'string' ? x : '');
  const handleOf = (url) => {
    const m = /^\/(@[^/?#]+)/.exec(str(url));
    if (!m) return '';
    try { return decodeURIComponent(m[1]).toLowerCase(); } catch { return m[1].toLowerCase(); }
  };
  const channelOf = (browse, name) => (browse && str(browse.browseId).startsWith('UC')
    ? { id: browse.browseId, handle: handleOf(browse.canonicalBaseUrl), name: str(name).trim() }
    : { id: '', handle: '', name: '' });
  const whole = (data) => { try { return JSON.stringify(data) || ''; } catch { return ''; } };
  const tap = (x) => x && x.onTap && x.onTap.innertubeCommand && x.onTap.innertubeCommand.browseEndpoint;

  // The newer kind of card ("lockup"): feeds, channel pages, the list beside a video.
  // What kind of video it is shows in badges whose place in the data keeps moving, so
  // those are looked for by their fixed names anywhere in the card's data.
  function lockupFacts(m) {
    const meta = (m.metadata && m.metadata.lockupMetadataViewModel) || {};
    const rows = (meta.metadata && meta.metadata.contentMetadataViewModel && meta.metadata.contentMetadataViewModel.metadataRows) || [];
    const first = (rows[0] && rows[0].metadataParts && rows[0].metadataParts[0] && rows[0].metadataParts[0].text) || {};
    const avatar = meta.image && meta.image.decoratedAvatarViewModel;
    const browse = tap(first.commandRuns && first.commandRuns[0]) || tap(avatar && avatar.rendererContext && avatar.rendererContext.commandContext);
    const all = whole(m);
    const percent = /"startPercent":(\d+)/.exec(all);
    return {
      id: str(m.contentId),
      video: m.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO',
      short: m.contentType === 'LOCKUP_CONTENT_TYPE_SHORT',
      title: str(meta.title && meta.title.content),
      channel: channelOf(browse, first.content),
      live: all.includes('THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE'),
      upcoming: all.includes('UpcomingEventReminderEndpoint'),
      members: all.includes('BADGE_MEMBERS_ONLY'),
      watched: percent ? Number(percent[1]) : 0,
    };
  }

  // The older kind of card: search results.
  function videoFacts(v) {
    const by = v.ownerText || v.longBylineText || v.shortBylineText || {};
    const run = (Array.isArray(by.runs) && by.runs[0]) || {};
    const title = v.title ? str(v.title.simpleText) || (Array.isArray(v.title.runs) ? v.title.runs.map((r) => str(r.text)).join('') : '') : '';
    const all = whole(v);
    const percent = /"percentDurationWatched":(\d+)/.exec(all);
    return {
      id: str(v.videoId),
      video: true,
      short: !!(v.navigationEndpoint && v.navigationEndpoint.reelWatchEndpoint),
      title,
      channel: channelOf(run.navigationEndpoint && run.navigationEndpoint.browseEndpoint, run.text),
      live: all.includes('BADGE_STYLE_TYPE_LIVE_NOW'),
      upcoming: !!v.upcomingEventData,
      members: all.includes('BADGE_STYLE_TYPE_MEMBERS_ONLY'),
      watched: percent ? Number(percent[1]) : 0,
    };
  }

  // A channel among the search results: only who it is.
  function channelFacts(c) {
    const browse = c.navigationEndpoint && c.navigationEndpoint.browseEndpoint;
    const name = c.title ? str(c.title.simpleText) || (Array.isArray(c.title.runs) ? c.title.runs.map((r) => str(r.text)).join('') : '') : '';
    return { id: '', video: false, short: false, title: '', channel: channelOf(browse || { browseId: c.channelId }, name), live: false, upcoming: false, members: false, watched: 0 };
  }

  // The big card of a channel that YouTube puts on top of the results of a search for
  // its name, and a channel's post among the results: only whose they are.
  function officialFacts(c) {
    const head = (c.header && c.header.pageHeaderViewModel) || {};
    const text = head.title && head.title.dynamicTextViewModel && head.title.dynamicTextViewModel.text;
    return { ...NOTHING, channel: channelOf(tap(c.rendererContext && c.rendererContext.commandContext), text && text.content) };
  }
  function postFacts(p) {
    const run = (p.authorText && Array.isArray(p.authorText.runs) && p.authorText.runs[0]) || {};
    const browse = (run.navigationEndpoint && run.navigationEndpoint.browseEndpoint) || (p.authorEndpoint && p.authorEndpoint.browseEndpoint);
    return { ...NOTHING, channel: channelOf(browse, run.text) };
  }

  // The channel of a Short as the link to it says it: the link carries a short record in
  // YouTube's binary form ("params", base64), and field 23 of it is the id of the Short's
  // channel (checked 2026-12 against the channel the mobile site names under each Short).
  // Only an id that looks like one counts; anything else gives "".
  function paramsChannel(params) {
    let bytes = '';
    try { bytes = atob(decodeURIComponent(str(params)).replace(/-/g, '+').replace(/_/g, '/')); } catch { return ''; }
    let i = 0;
    const number = () => {
      let n = 0;
      for (let shift = 0; ; shift += 7) {
        if (i >= bytes.length || shift > 49) throw new Error('cut short');
        const b = bytes.charCodeAt(i++);
        n += (b & 127) * 2 ** shift;
        if (!(b & 128)) return n;
      }
    };
    try {
      while (i < bytes.length) {
        const key = number();
        const type = key % 8;
        if (type === 0) number();
        else if (type === 1) i += 8;
        else if (type === 5) i += 4;
        else if (type === 2) {
          const length = number();
          const value = bytes.slice(i, i + length);
          i += length;
          if (Math.floor(key / 8) === 23 && /^UC[\w-]{22}$/.test(value)) return value;
        } else return '';
      }
    } catch {
      return '';
    }
    return '';
  }

  // A Short in a shelf of Shorts: its title, and its channel where the card says it (the
  // name and picture under the Short, which this site does not show today), else where
  // the link to the Short does (an id only: a channel on the list by its name alone is
  // found once a video card of it has taught the list its id).
  function shortFacts(s) {
    const below = s.belowThumbnailMetadata || {};
    const avatar = below.avatar && below.avatar.avatarViewModel;
    const command = (x) => x && x.innertubeCommand;
    const browse = command(avatar && avatar.endpoint) && command(avatar.endpoint).browseEndpoint;
    const watch = command(s.onTap) && command(s.onTap).reelWatchEndpoint;
    let channel = channelOf(browse, below.primaryText && below.primaryText.content);
    if (!channel.id) {
      const id = paramsChannel(watch && watch.params);
      if (id) channel = { id, handle: '', name: '' };
    }
    const title = str(s.overlayMetadata && s.overlayMetadata.primaryText && s.overlayMetadata.primaryText.content);
    return { ...NOTHING, id: str(watch && watch.videoId), short: true, title, channel };
  }
  // The parts YouTube gives a promoted video: a Short with any of them is not read at all,
  // so no rule can ever go by it (this extension hides no ads).
  const AD_DATA = /"(adSlot\w*|promoted\w*|adBadge\w*|adInfo\w*|inFeedAd\w*|impressionUrls|clickTrackingUrls)":|"isAd":true|BADGE_STYLE_TYPE_AD/;

  const NOTHING = Object.freeze({ id: '', video: false, short: false, title: '', channel: { id: '', handle: '', name: '' }, live: false, upcoming: false, members: false, watched: 0 });
  const known = new WeakMap(); // a card's data -> what was read from it

  // What kind of element holds what kind of data.
  const READERS = {
    'ytd-rich-item-renderer': (d) => (d.content && d.content.lockupViewModel ? [d.content.lockupViewModel, lockupFacts] : d.content && d.content.videoRenderer ? [d.content.videoRenderer, videoFacts] : null),
    'yt-lockup-view-model': (d) => (d.contentId ? [d, lockupFacts] : d.content && d.content.lockupViewModel ? [d.content.lockupViewModel, lockupFacts] : null),
    'ytd-video-renderer': (d) => (d.videoId ? [d, videoFacts] : null),
    'ytd-compact-video-renderer': (d) => (d.videoId ? [d, videoFacts] : null),
    'ytd-grid-video-renderer': (d) => (d.videoId ? [d, videoFacts] : null),
    'ytd-channel-renderer': (d) => (d.channelId ? [d, channelFacts] : null),
    'yt-official-card-view-model': (d) => (d.header && d.header.pageHeaderViewModel && !AD_DATA.test(whole(d)) ? [d, officialFacts] : null),
    'ytd-post-renderer': (d) => (d.postId ? [d, postFacts] : null),
    'ytm-shorts-lockup-view-model': (d) => (d.onTap && d.overlayMetadata && !AD_DATA.test(whole(d)) ? [d, shortFacts] : null),
    // (a newer build of the same card that YouTube uses in places; read only if its data is the same)
    'ytm-shorts-lockup-view-model-v2': (d) => (d.onTap && d.overlayMetadata && !AD_DATA.test(whole(d)) ? [d, shortFacts] : null),
  };
  const CARDS = Object.keys(READERS).join(',');
  // In a feed the newer card sits in a holder that has the data; the card itself has none.
  const HOLDER = 'ytd-rich-item-renderer';
  // A Short's title and picture are left as they are ("calm" does not change them).
  const SHORTS = new Set(['ytm-shorts-lockup-view-model', 'ytm-shorts-lockup-view-model-v2']);
  // These are only ever asked whose they are: nothing in them is changed.
  const WHOSE_ONLY = new Set(['yt-official-card-view-model', 'ytd-post-renderer']);

  // What a card is about, and the data that says so (the same data: nothing has changed).
  function read(el) {
    let data = dataOf(el);
    if ((!data || !Object.keys(data).length) && el.localName === 'yt-lockup-view-model') {
      const holder = el.closest(HOLDER);
      data = holder && dataOf(holder);
    }
    if (!data || typeof data !== 'object') return [null, NOTHING];
    if (known.has(data)) return [data, known.get(data)];
    let facts = NOTHING;
    try {
      const found = READERS[el.localName](data);
      if (found && found[0] && typeof found[0] === 'object') facts = found[1](found[0]);
    } catch {
      facts = NOTHING;
    }
    known.set(data, facts);
    return [data, facts];
  }

  // ---- blocking ----

  function isBlocked(facts) {
    const { id, handle, name } = facts.channel;
    if (id && blockIds.has(id)) return true;
    if (handle && blockHandles.has(handle)) return true;
    if (name && blockNames.size && blockNames.has(name.toLowerCase())) return true;
    if (facts.title && blockWords.length) {
      const title = facts.title.toLowerCase();
      for (const word of blockWords) if (title.includes(word)) return true;
    }
    return false;
  }

  // ---- subscription groups ----

  // Every channel a card says it is from: a video made by several channels together names
  // them all, in the list that opens from its line of names. null: it cannot be told (or the
  // card has a sign of an ad), and then the card is never marked.
  const owners = new WeakMap(); // a card's data -> { ids, handles } or null
  function ownersOf(data) {
    if (owners.has(data)) return owners.get(data);
    let found = null;
    try {
      const c = data.content || data;
      const lockup = c.lockupViewModel || (c.contentId ? c : null);
      const video = c.videoRenderer || (c.videoId ? c : null);
      const short = c.shortsLockupViewModel || (c.onTap && c.overlayMetadata ? c : null);
      const post = c.postRenderer || (c.postId ? c : null);
      if (AD_DATA.test(whole(data))) {
        found = null;
      } else if (short || post) {
        const { id, handle } = (short ? shortFacts(short) : postFacts(post)).channel;
        if (id) found = { ids: [id], handles: handle ? [handle] : [] };
      } else if (lockup || video) {
        const meta = lockup && lockup.metadata && lockup.metadata.lockupMetadataViewModel;
        const said = whole(lockup ? [meta && meta.image, meta && meta.metadata] : [video.ownerText, video.longBylineText, video.shortBylineText]);
        const ids = [...new Set(Array.from(said.matchAll(/"browseId":"(UC[\w-]{10,38})"/g), (m) => m[1]))];
        const handles = [...new Set(Array.from(said.matchAll(/"(?:canonicalBaseUrl|url)":"(\/@[^"]+)"/g), (m) => handleOf(m[1])).filter(Boolean))];
        // (made together, but the others are not named: not known)
        const together = /"(?:showDialogCommand|showSheetCommand|avatarStackViewModel)"/.test(said);
        if ((ids.length || handles.length) && !(together && Math.max(ids.length, handles.length) < 2)) found = { ids, handles };
      }
    } catch {
      found = null;
    }
    owners.set(data, found);
    return found;
  }

  function isOutside(data) {
    const from = data && ownersOf(data);
    if (!from) return false;
    if (from.ids.length) return !from.ids.some((id) => group.ids.has(id));
    // by handle only where the card has no id, and only if every handle of the group is known
    return group.allHandles && !from.handles.some((handle) => group.handles.has(handle));
  }

  // Tell content.js who a blocked channel is, so that an entry the user typed as a name or
  // a handle gets its id (and the list in the popup shows a name for it).
  const told = new Set();
  function learn(channel) {
    if (!unfinished || !channel.id || told.has(channel.id)) return;
    if (!(blockIds.has(channel.id) || blockHandles.has(channel.handle) || blockNames.has(channel.name.toLowerCase()))) return;
    told.add(channel.id);
    document.dispatchEvent(new CustomEvent('ytc-learn', { detail: JSON.stringify(channel) }));
  }

  // ---- calmer titles ----

  // Written in capitals for a reason: left as they are.
  const KEEP = new Set(('AI AMA AMD AMG API AR ASMR ASUS ATP BBC BMW BTS CEO CIA CNN CPU CSS CTO DC DIY DJ DLC DNA EU EV FAQ FBI FIFA FPS GDP GPS GPT GPU GTA GTX '
    + 'HBO HD HDMI HDR HTML IBM II III IKEA IMAX IQ IRL ISS IV IX JFK KFC LA LCD LED LEGO LLM LOL MC MIT MLB MMA MMO MSI NASA NATO NBA NCAA NFL NFT NHL NPC NSA NYC '
    + 'NVIDIA OK OLED OMG PC PGA PHP POV RAM RGB RIP RNA RPG RTX SQL SSD SUV TNT TV UAE UCLA UEFA UFC UFO UHD UK UN US USA USB USSR VFX VI VII VIII VIP VR VS WRC WTF WWE WWI WWII XI XII XL XXL').split(' '));
  // Short words that are shouted more often than they are abbreviations.
  const SHOUTED = new Set(('ALL AND ANY ARE BAD BIG BUT CAN DAY DID END FOR GET GOD GOT HAS HE HER HIS HOW IF IN IS IT ITS MAN ME MY NEW NO NOT NOW OF OFF OH OLD ON ONE OR OUR OUT SHE SO THE TO TOO TOP TWO UP WAR WAS WAY WE WHO WHY WIN WON WOW YES YET YOU').split(' '));
  const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’]*/gu;
  const letters = (w) => (w.match(/\p{L}/gu) || []).length;
  const isCaps = (w) => !/\p{N}/u.test(w) && w === w.toUpperCase() && w !== w.toLowerCase();

  // A title with its shouted words in normal case. A title that is mostly capitals becomes
  // a plain sentence; in any other title only the shouted words change. Names lose their
  // capital with the rest ("PARIS" becomes "paris"): what was a name cannot be told.
  function calmer(title) {
    const words = title.match(WORD) || [];
    const real = words.filter((w) => letters(w) >= 2 && !/\p{N}/u.test(w));
    const caps = real.filter(isCaps);
    if (!caps.length) return title;
    const mostly = caps.length >= 2 && caps.length / real.length >= 0.5;
    const shouted = (w) => {
      if (!isCaps(w) || KEEP.has(w)) return false;
      const n = letters(w);
      if (mostly) return n >= 2 || w !== 'I';
      return n >= 4 || (n >= 2 && SHOUTED.has(w));
    };
    return title.replace(WORD, (w, at) => {
      if (!shouted(w)) return w;
      const before = title.slice(0, at).trimEnd();
      // the first word of the title, or of a part of it
      const starts = before === '' || /[.!?:|•·–—(\[“"]$/.test(before) || /\s[-/]$/.test(before);
      const low = w.toLowerCase();
      return starts ? low.charAt(0).toUpperCase() + low.slice(1) : low;
    });
  }

  // The element with a card's title in it, where the title is one plain piece of text.
  function titleTextOf(el) {
    const holder = el.localName === 'yt-lockup-view-model'
      ? el.querySelector('a.ytLockupMetadataViewModelTitle>span, h3 a>span')
      : el.querySelector('a#video-title>yt-formatted-string, span#video-title, yt-formatted-string#video-title');
    if (!holder || holder.childNodes.length !== 1 || holder.firstChild.nodeType !== 3) return null;
    return holder;
  }

  const calmed = new WeakMap(); // a title's element -> { original, shown }

  function calmTitle(holder, on) {
    const node = holder.firstChild;
    const now = node.nodeValue;
    const mine = calmed.get(holder);
    if (!on) {
      if (mine && now === mine.shown) node.nodeValue = mine.original;
      calmed.delete(holder);
      return;
    }
    if (mine && now === mine.shown) return; // still as left here
    const shown = calmer(now);
    if (shown === now) {
      calmed.delete(holder);
      return;
    }
    calmed.set(holder, { original: now, shown });
    node.nodeValue = shown;
  }

  // The big title of the video that is playing.
  function calmWatchTitle() {
    const holder = document.querySelector('ytd-watch-metadata #title h1 yt-formatted-string');
    if ((calmTitles || undoTitles) && holder && holder.childNodes.length === 1 && holder.firstChild.nodeType === 3) calmTitle(holder, calmTitles);
  }

  // ---- real frames as pictures ----
  // For every video YouTube keeps frames taken from the video itself, beside the picture
  // the channel made. "hq720_2" is the frame from the middle, in the size of the usual
  // picture; older videos only have the smaller "hq2". A video that has neither keeps its
  // own picture.
  const FRAMES = ['hq720_2', 'hq2'];
  const PICTURE = /^https:\/\/i\d?\.ytimg\.com\/vi(?:_webp)?\/([\w-]{11})\//;
  const frames = new Map(); // video id -> address of its frame, null if it has none, or a promise while looking
  const swapped = new WeakMap(); // an <img> -> { original, shown }

  function loads(url) {
    return new Promise((resolve) => {
      const img = new Image();
      // YouTube answers for a picture it does not have with a grey 120x90 placeholder.
      img.onload = () => resolve(img.naturalWidth > 120);
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }

  async function frameOf(id) {
    for (const name of FRAMES) {
      const url = `https://i.ytimg.com/vi/${id}/${name}.jpg`;
      if (await loads(url)) return url;
    }
    return null;
  }

  function calmThumb(el, facts, on) {
    const img = el.querySelector('yt-thumbnail-view-model img, ytd-thumbnail img');
    if (!img) return;
    const src = img.getAttribute('src') || '';
    const mine = swapped.get(img);
    const wanted = on && facts.video && facts.id && !facts.short && !facts.live && !facts.upcoming;
    if (!wanted) {
      if (mine && src === mine.shown) img.setAttribute('src', mine.original);
      swapped.delete(img);
      return;
    }
    if (mine && src === mine.shown) return; // still as left here
    const m = PICTURE.exec(src);
    if (!m || m[1] !== facts.id) return; // not loaded yet, or not this video's picture
    const frame = frames.get(facts.id);
    if (frame === null) return;
    if (typeof frame === 'string') {
      swapped.set(img, { original: src, shown: frame });
      img.setAttribute('src', frame);
      return;
    }
    if (!frame) frames.set(facts.id, frameOf(facts.id).then((url) => { frames.set(facts.id, url); lookSoon(); }));
  }

  // ---- marking ----

  const SUBS_PAGE = 'ytd-browse[page-subtype="subscriptions"]';

  const mark = (el, name, on) => { if (el.hasAttribute(name) !== on) el.toggleAttribute(name, on); };
  const seen = new WeakMap(); // a card -> { data, round } of the last look at it

  // One card that cannot be read (YouTube changed its data) must not stop the others, nor
  // what comes after the cards. Said once.
  let lookFailed = false;
  function attempt(fn, ...args) {
    try {
      return fn(...args);
    } catch (error) {
      if (!lookFailed) console.error('YT Customizer (cards):', error);
      lookFailed = true;
      return undefined;
    }
  }
  const look = (el) => attempt(lookCard, el);

  function lookCard(el) {
    const [data, facts] = read(el);
    const last = seen.get(el);
    const same = last && last.data === data && last.round === round;
    if (!same) {
      seen.set(el, { data, round });
      mark(el, 'ytc-watched', facts.watched >= watchedFrom);
      mark(el, 'ytc-live', facts.live);
      mark(el, 'ytc-upcoming', facts.upcoming);
      mark(el, 'ytc-members', facts.members);
      mark(el, 'ytc-short', facts.short);
      const blocked = facts !== NOTHING && isBlocked(facts);
      mark(el, 'ytc-blocked', blocked);
      if (blocked) learn(facts.channel);
    }
    // (the page can get its label after its cards: asked on every look)
    if (group) mark(el, 'ytc-offgroup', isOutside(data) && !!el.closest(SUBS_PAGE));
    else if (undoGroup) mark(el, 'ytc-offgroup', false);
    // What a card shows is checked on every look: YouTube can redraw it at any time.
    if (el.localName === HOLDER || SHORTS.has(el.localName) || WHOSE_ONLY.has(el.localName)) return;
    if (calmTitles || undoTitles) {
      const holder = titleTextOf(el);
      if (holder) calmTitle(holder, calmTitles);
    }
    if (calmThumbs || calmThumbsSubs || undoThumbs) {
      // The Subscriptions page has a switch of its own: there the user chose the channels.
      const on = calmThumbs === calmThumbsSubs ? calmThumbs : (el.closest(SUBS_PAGE) ? calmThumbsSubs : calmThumbs);
      calmThumb(el, facts, on);
    }
  }

  // The "Shorts" tab of a channel's page, found by where it leads (its name is translated).
  function markTabs() {
    for (const page of document.querySelectorAll('ytd-browse[page-subtype="channels"]')) {
      const data = dataOf(page);
      const tabs = data && data.contents && data.contents.twoColumnBrowseResultsRenderer && data.contents.twoColumnBrowseResultsRenderer.tabs;
      if (!Array.isArray(tabs)) continue;
      // The tabs on the screen are told apart by their place in the data. That holds only
      // while there are as many of the one as of the other (measured 2026-12: the search
      // field at the end of the row is one more in both, in the data as another kind of
      // entry). If the numbers differ, no tab is marked, so that the switch can never hide
      // the wrong one.
      const shapes = page.querySelectorAll('#tabsContent yt-tab-shape');
      const known = shapes.length === tabs.length;
      shapes.forEach((shape, i) => {
        const tab = known && tabs[i] && tabs[i].tabRenderer;
        const url = str(tab && tab.endpoint && tab.endpoint.commandMetadata && tab.endpoint.commandMetadata.webCommandMetadata && tab.endpoint.commandMetadata.webCommandMetadata.url);
        mark(shape, 'ytc-shorts-tab', /\/shorts$/.test(url));
      });
    }
  }

  // ---- whose page this is ----
  // For the popup's "Block this channel": the channel of the page showing (a channel's
  // page, or a video), written on <html> for content.js to pass on.
  let hereKey = ''; // the page the answer below belongs to
  function noteChannelHere() {
    let here = null;
    let key = '';
    try {
      const path = location.pathname;
      if (path === '/watch') {
        const player = document.getElementById('movie_player');
        const id = player && player.getVideoData && player.getVideoData().video_id;
        const link = document.querySelector('ytd-watch-metadata ytd-video-owner-renderer a[href^="/@"]');
        key = `video ${id} ${link ? link.getAttribute('href') : ''}`;
        if (key === hereKey) return; // asked for this video already
        const details = id && player.getPlayerResponse && player.getPlayerResponse() && player.getPlayerResponse().videoDetails;
        if (details && details.videoId === id && str(details.channelId).startsWith('UC')) here = { id: details.channelId, handle: handleOf(link && link.getAttribute('href')), name: str(details.author) };
      } else if (/^\/(@|channel\/|c\/|user\/)/.test(path)) {
        const page = Array.from(document.querySelectorAll('ytd-browse[page-subtype="channels"]')).find((b) => !b.hasAttribute('hidden'));
        const meta = page && dataOf(page) && dataOf(page).metadata && dataOf(page).metadata.channelMetadataRenderer;
        key = `channel ${meta ? meta.externalId : ''}`;
        if (meta && str(meta.externalId).startsWith('UC')) here = { id: meta.externalId, handle: handleOf(str(meta.vanityChannelUrl).replace(/^https?:\/\/[^/]+/, '')), name: str(meta.title) };
      }
    } catch {
      here = null;
    }
    hereKey = here ? key : '';
    const text = here ? JSON.stringify(here) : '';
    if ((root.getAttribute('data-ytc-here') || '') !== text) {
      if (text) root.setAttribute('data-ytc-here', text);
      else root.removeAttribute('data-ytc-here');
    }
  }

  // ---- when to look ----
  // New cards are looked at as soon as they are in the page, before the browser draws
  // them. YouTube also reuses a card for another video without adding anything, so every
  // change in the page is followed by a look at all cards, a moment later.

  function lookAll() {
    for (const el of document.querySelectorAll(CARDS)) look(el);
    attempt(markTabs);
    attempt(calmWatchTitle);
    attempt(noteChannelHere);
    undoTitles = false;
    undoThumbs = false;
    undoGroup = false;
  }

  let soon = 0;
  function lookSoon() {
    if (soon) return;
    soon = setTimeout(() => {
      soon = 0;
      lookAll();
    }, 150);
  }

  const observer = new MutationObserver((records) => {
    let outside = false;
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      // The player redraws its clock and bars all the time; nothing in it is a card.
      if (!target || (target.closest && target.closest('#movie_player, #shorts-player, ytd-live-chat-frame'))) continue;
      outside = true;
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches(CARDS)) look(node);
        if (node.firstElementChild) for (const el of node.querySelectorAll(CARDS)) look(el);
      }
    }
    if (outside) lookSoon();
  });

  readSettings();
  readLists();
  readGroup();
  document.addEventListener('ytc-settings', () => { readSettings(); lookAll(); });
  document.addEventListener('ytc-lists', () => { readLists(); lookAll(); });
  document.addEventListener('ytc-groups', () => { readGroup(); lookAll(); });
  document.addEventListener('yt-navigate-finish', lookSoon);
  document.addEventListener('yt-page-data-updated', lookSoon);
  observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src'] });
})();
