// YouTube's mobile site (m.youtube.com): reads what each video card is, and marks the cards.
// Runs in the page's own world, like page-cards.js on the desktop site. The mobile site is
// built from other elements and keeps other data on them, so this is a file of its own;
// the parts that do not depend on the page (blocking, calmer titles, real frames) are
// copies of the ones in page-cards.js.
//
// Marks on a video card (a Short in a shelf of Shorts is one too), for the style rules in
// m-feeds.js to go by:
//   ytc-watched   the user has watched at least the set share of it
//   ytc-live      it is live now          ytc-upcoming   it has not started yet
//   ytc-members   it is for channel members only         ytc-short   it is a Short
//   ytc-blocked   its channel is on the block list, or its title has a blocked word
//   ytc-ad        it is an ad: it gets none of the marks above, ever
//   ytc-read      it has been read: the marks above are right (see "cards without data")
// Other marks:
//   ytc-page on <ytm-browse>     what that page is: "home", "subscriptions" or "channel"
//                                (YouTube uses the same element for one page after another)
//   ytc-extra on an entry of the search results that is not a result: "ad" or "shelf"
//   ytc-shorts-tab               on the "Shorts" tab of a channel's page
//   data-ytc-here on <html>      the channel of the page showing, for "Block this channel"
// Nothing is hidden here; a mark by itself changes nothing on the page.
//
// With "calm" switched on it also changes what a card shows: a title written in capitals
// is shown in normal case, and the picture is replaced by a frame from the video itself.
// Both can be switched back at any time.
//
// Settings and lists arrive from m-content.js in the data-ytc-settings and data-ytc-lists
// attributes of <html>.
//
// Everything here depends on the inside of YouTube's mobile pages as they were in 2026-12.
// A card whose data is not as expected gets no marks and is left exactly as YouTube made it.
// Nothing is asked of YouTube's servers here: only what the page already holds is read.
// (The one thing loaded is a picture of the video from YouTube's picture server, the same
// way the page loads its pictures, and only with "real frames" switched on.)
(() => {
  'use strict';

  if (window.__ytcMobileCardsScript) return;
  window.__ytcMobileCardsScript = true;

  const root = document.documentElement;

  let watchedFrom = 80;
  let calmTitles = false;
  let calmThumbs = false; // real frames as pictures, on every page but Subscriptions
  let calmThumbsSubs = false; // the same on the Subscriptions page
  // The block list, ready for looking up. blockNames holds only the channels the list
  // knows by name alone: two channels can share a name, so a channel known by id or handle
  // is never matched by its name.
  let blockIds = new Set();
  let blockHandles = new Set();
  let blockNames = new Set();
  let blockWords = [];
  let unfinished = false; // some channel on the list is not known by id, handle and name yet
  let round = 0; // goes up whenever settings or lists change: every card is looked at again
  // Calm was switched off a moment ago: the next look at all cards puts back what it changed.
  let undoTitles = false;
  let undoThumbs = false;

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
    const perRow = s.phone && s.phone.perRow && typeof s.phone.perRow === 'object' ? Object.values(s.phone.perRow) : [];
    marksForSettings = calmTitles || calmThumbs || calmThumbsSubs
      || (Array.isArray(s.hide) && s.hide.length > 0)
      || !!(s.watched && (s.watched.mode === 'dim' || s.watched.mode === 'hide'))
      || perRow.some((n) => n > 0)
      || !!s.markSearch;
    round += 1;
  }

  // Cards are read and marked only while something needs their marks: a rule that hides,
  // dims or resizes cards, a block list, or "calm". With all of that off this script
  // leaves the cards alone, which spares a phone's battery.
  let marksForSettings = false;
  let marksForLists = false;
  const cardsWanted = () => marksForSettings || marksForLists || undoTitles || undoThumbs;

  const told = new Set(); // channels m-content.js has been told about (see learn)

  function readLists() {
    const l = readJson('data-ytc-lists');
    const channels = Array.isArray(l.channels) ? l.channels : [];
    blockIds = new Set(channels.map((c) => c.id).filter(Boolean));
    blockHandles = new Set(channels.map((c) => c.handle).filter(Boolean));
    blockNames = new Set(channels.filter((c) => !c.id && !c.handle && c.name).map((c) => c.name.toLowerCase()));
    blockWords = (Array.isArray(l.words) ? l.words : []).filter((w) => typeof w === 'string' && w);
    unfinished = channels.some((c) => !c.id || !c.handle || !c.name);
    marksForLists = channels.length > 0 || blockWords.length > 0;
    told.clear(); // the list is another one now: what it still lacks may be told again
    round += 1;
  }

  // ---- reading a card ----

  // The data YouTube gave an element. On the mobile site it is a plain property.
  function dataOf(el) {
    try {
      const d = el.data;
      return d && typeof d === 'object' ? d : null;
    } catch {
      return null;
    }
  }

  const str = (x) => (typeof x === 'string' ? x : '');
  // A piece of text as YouTube's data holds it (three builds).
  const textOf = (t) => (t ? str(t.simpleText) || (Array.isArray(t.runs) ? t.runs.map((r) => str(r.text)).join('') : '') || str(t.content) : '');
  const handleOf = (url) => {
    const m = /^\/(@[^/?#]+)/.exec(str(url));
    if (!m) return '';
    try { return decodeURIComponent(m[1]).toLowerCase(); } catch { return m[1].toLowerCase(); }
  };
  // "http://www.youtube.com/@name" -> "/@name"
  const pathOf = (url) => str(url).replace(/^https?:\/\/[^/]+/, '');
  const channelOf = (browse, name) => (browse && str(browse.browseId).startsWith('UC')
    ? { id: browse.browseId, handle: handleOf(browse.canonicalBaseUrl), name: str(name).trim() }
    : { id: '', handle: '', name: '' });
  const whole = (data) => { try { return JSON.stringify(data) || ''; } catch { return ''; } };
  const tap = (x) => x && x.onTap && x.onTap.innertubeCommand && x.onTap.innertubeCommand.browseEndpoint;

  // The usual card of the mobile site, in its big build (search results, the list under a
  // video; data "videoWithContextRenderer") and its small build (a channel's tabs and
  // shelves; data "compactVideoRenderer"). What kind of video it is shows in two short
  // lists, the labels on the picture and the badges under the title; those are looked
  // through as text, because YouTube keeps moving things around inside them.
  function videoFacts(v) {
    const by = v.shortBylineText || v.longBylineText || v.ownerText || {};
    const run = (Array.isArray(by.runs) && by.runs[0]) || {};
    let browse = run.navigationEndpoint && run.navigationEndpoint.browseEndpoint;
    if (!browse) {
      // some cards say whose they are only on the channel's picture
      const picture = v.channelThumbnail && v.channelThumbnail.channelThumbnailWithLinkRenderer;
      browse = picture && picture.navigationEndpoint && picture.navigationEndpoint.browseEndpoint;
    }
    const labels = whole([v.thumbnailOverlays, v.badges]);
    const percent = /"percentDurationWatched":(\d+)/.exec(labels);
    return {
      ad: false,
      id: str(v.videoId),
      video: true,
      short: !!(v.navigationEndpoint && v.navigationEndpoint.reelWatchEndpoint),
      title: textOf(v.headline || v.title),
      channel: channelOf(browse, run.text),
      live: labels.includes('"style":"LIVE"') || labels.includes('BADGE_STYLE_TYPE_LIVE_NOW'),
      upcoming: !!v.upcomingEventData || labels.includes('"style":"UPCOMING"'),
      members: labels.includes('BADGE_STYLE_TYPE_MEMBERS_ONLY'),
      // How much was watched, where YouTube says so; where it only says "watched", all of it.
      watched: percent ? Number(percent[1]) : v.isWatched === true ? 100 : 0,
    };
  }

  // The newer kind of card ("lockup"), the same data as on the desktop site: hashtag
  // pages have it, and YouTube is moving its other pages to it.
  function lockupFacts(m) {
    const meta = (m.metadata && m.metadata.lockupMetadataViewModel) || {};
    const rows = (meta.metadata && meta.metadata.contentMetadataViewModel && meta.metadata.contentMetadataViewModel.metadataRows) || [];
    const first = (rows[0] && rows[0].metadataParts && rows[0].metadataParts[0] && rows[0].metadataParts[0].text) || {};
    const avatar = meta.image && meta.image.decoratedAvatarViewModel;
    const browse = tap(first.commandRuns && first.commandRuns[0]) || tap(avatar && avatar.rendererContext && avatar.rendererContext.commandContext);
    const all = whole(m);
    const percent = /"startPercent":(\d+)/.exec(all);
    return {
      ad: false,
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

  // A channel among the search results: only who it is.
  function channelFacts(c) {
    const browse = c.navigationEndpoint && c.navigationEndpoint.browseEndpoint;
    return { ...NOTHING, channel: channelOf(browse || { browseId: c.channelId }, textOf(c.title || c.displayName)) };
  }

  // The channel of a Short as the link to it says it: the link carries a short record in
  // YouTube's binary form ("params", base64), and field 23 of it is the id of the Short's
  // channel (checked 2026-12 against the channel named under each Short on this site).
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
  // name and picture under the Short, a link to the channel), else where the link to the
  // Short does (an id only).
  function shortFacts(s) {
    const below = s.belowThumbnailMetadata || {};
    const avatar = below.avatar && below.avatar.avatarViewModel;
    const command = (x) => x && x.innertubeCommand;
    const browse = command(avatar && avatar.endpoint) && command(avatar.endpoint).browseEndpoint;
    const watch = command(s.onTap) && command(s.onTap).reelWatchEndpoint;
    let channel = channelOf(browse, textOf(below.primaryText));
    if (!channel.id) {
      const id = paramsChannel(watch && watch.params);
      if (id) channel = { id, handle: '', name: '' };
    }
    return { ...NOTHING, id: str(watch && watch.videoId), short: true, title: textOf(s.overlayMetadata && s.overlayMetadata.primaryText), channel };
  }

  const NOTHING = Object.freeze({ ad: false, id: '', video: false, short: false, title: '', channel: Object.freeze({ id: '', handle: '', name: '' }), live: false, upcoming: false, members: false, watched: 0 });
  // An ad: nothing about it is read, so no rule can ever go by it.
  const AD = Object.freeze({ ...NOTHING, ad: true });

  // What kind of element holds what kind of data. Data that is not as expected reads as
  // "nothing": the card then gets no marks.
  const READERS = {
    'ytm-video-with-context-renderer': (d) => (d.videoId ? videoFacts(d) : NOTHING),
    'ytm-compact-video-renderer': (d) => (d.videoId ? videoFacts(d) : NOTHING),
    'yt-lockup-view-model': (d) => (d.contentId ? lockupFacts(d) : NOTHING),
    'ytm-compact-channel-renderer': (d) => (d.channelId ? channelFacts(d) : NOTHING),
    'ytm-shorts-lockup-view-model': (d) => (d.onTap && d.overlayMetadata ? shortFacts(d) : NOTHING),
  };
  // (In a feed's grid every card sits in a holder, <ytm-rich-item-renderer>. The holder
  // is not read: the style rules find it by the card inside it.)
  const CARDS = Object.keys(READERS).join(',');
  // These show no title and no picture of a video that "calm" could change (a Short's
  // are left as they are).
  const NO_FACE = new Set(['ytm-compact-channel-renderer', 'ytm-shorts-lockup-view-model']);

  // ---- ads ----
  // This extension hides no ads and changes none. An ad that looks like a video card must
  // therefore never get a mark. Three signs, any one is enough. Two can be seen as soon
  // as the card is in the page:
  // the name of the element or of one it sits in ("ad-slot-renderer",
  // "ytm-promoted-video-renderer", "ytm-in-feed-ad-layout-renderer"...),
  const AD_NAME = /(^|-)ads?(-|$)|promoted|sponsor|sparkles|(^|-)pyv(-|$)/;
  // and the label every ad must show ("Sponsored"), by the names of its element.
  // (The same list as AD_LABELS in m-feeds.js. A card that only looks like an ad by one
  // of these is left alone too: wrongly leaving a video alone costs little.)
  const AD_LABEL = 'ad-badge-view-model,feed-ad-metadata-view-model,[class*="AdBadge"],.badge-style-type-ad,.ytBadgeShapePromoted,[data-type="BADGE_STYLE_TYPE_AD"]';
  // The third comes with the card's data: the parts YouTube gives a promoted video.
  const AD_DATA = /"(adSlot\w*|promoted\w*|adBadge\w*|adInfo\w*|inFeedAd\w*|impressionUrls|clickTrackingUrls)":|"isAd":true|BADGE_STYLE_TYPE_AD/;
  // The elements that are a whole page: the look upwards for an ad's name stops there.
  const PAGES = new Set(['ytm-browse', 'ytm-search', 'ytm-watch', 'ytm-app', 'body']);

  const adsKnown = new WeakSet(); // elements found to be ads (an ad stays one)
  function inAd(el) {
    if (adsKnown.has(el)) return true;
    let ad = false;
    for (let p = el; p && !PAGES.has(p.localName); p = p.parentElement) {
      if (AD_NAME.test(p.localName)) {
        ad = true;
        break;
      }
    }
    if (!ad) ad = el.querySelector(AD_LABEL) !== null;
    if (ad) adsKnown.add(el);
    return ad;
  }

  const known = new WeakMap(); // a card's data -> what was read from it

  // What a card is about. (An ad by its name may have no data yet.)
  function factsOf(el, data) {
    if (inAd(el)) return AD;
    if (!data) return NOTHING;
    let facts = known.get(data);
    if (facts) return facts;
    try {
      facts = AD_DATA.test(whole(data)) ? AD : READERS[el.localName](data);
    } catch {
      facts = NOTHING;
    }
    known.set(data, facts);
    return facts;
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

  // Tell m-content.js who a blocked channel is, so that an entry the user typed as a name
  // or a handle gets its id (and the list in the settings shows a name for it). Many cards
  // of the mobile site know a channel by its id and name only, so this matters more here
  // than on the desktop site: an entry typed as a handle starts to work once the channel
  // was seen with its handle and id together (in search results, on its own page or on
  // the page of one of its videos).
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

  // Where each kind of card has its title.
  const TITLE = {
    'ytm-video-with-context-renderer': '.media-item-headline>span',
    'ytm-compact-video-renderer': '.YtmCompactMediaItemHeadline>span',
    'yt-lockup-view-model': 'a.ytLockupMetadataViewModelTitle>span',
  };
  // The big title of the video that is playing.
  const WATCH_TITLE = 'ytm-watch ytm-slim-video-metadata-section-renderer .ytVideoMetadataViewModelTitle>span';

  // The element with a title in it, where the title is one plain piece of text.
  const plainText = (holder) => (holder && holder.childNodes.length === 1 && holder.firstChild.nodeType === 3 ? holder : null);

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

  function calmWatchTitle() {
    if (!calmTitles && !undoTitles) return;
    const holder = plainText(document.querySelector(WATCH_TITLE));
    if (holder) calmTitle(holder, calmTitles);
  }

  // ---- real frames as pictures ----
  // For every video YouTube keeps frames taken from the video itself, beside the picture
  // the channel made. The frame from the middle of the video is used. It comes in four
  // sizes, here largest first, with how wide each picture is:
  const LADDER = [['hq720_2', 1280], ['sd2', 640], ['hq2', 480], ['mq2', 320]];
  // Which one is taken goes by two things. It is never a larger file than the picture
  // YouTube chose for the card (the name of that picture's file says its size): this is
  // the largest frame for each. And it is no larger than the place it is shown in needs
  // (framesFor, below). Where that size is missing the next smaller one is taken; a video
  // that has no frames keeps its own picture, and so does a picture whose file has a name
  // not listed here.
  const LARGEST = {
    default: 'mq2',
    mqdefault: 'mq2', // 320 wide: small cards
    hqdefault: 'hq2', // 480 wide
    sddefault: 'sd2', // 640 wide: big cards
    hq720: 'hq720_2', // 1280 wide
    maxresdefault: 'hq720_2',
  };
  // The frames to try for a picture of the size YouTube chose that is shown `shown`
  // CSS pixels wide: the smallest one that still fills the place it is shown in, then the
  // smaller ones. This matters a lot: the Home page asks for its largest picture (and
  // gets it from YouTube made smaller), also for the small cards of three or more in a
  // row. The full large frame for each of those was 40 to 110 KB where 5 to 15 KB do; a
  // screen full of them came late and one after the other, a flicker while scrolling
  // (measured 2026-12). `shown` 0 means not known: then the largest allowed.
  function framesFor(size, shown) {
    const top = LADDER.findIndex(([name]) => name === LARGEST[size]);
    const needed = shown * (window.devicePixelRatio || 1) * 0.9;
    let first = top;
    for (let i = LADDER.length - 1; i > top; i--) {
      if (LADDER[i][1] >= needed) { first = i; break; }
    }
    return LADDER.slice(first).map(([name]) => name);
  }
  // The address of a video's picture: the video's id, and the name of the file.
  const PICTURE = /^https:\/\/i\d?\.ytimg\.com\/vi(?:_webp)?\/([\w-]{11})\/(\w+)\./;
  const THUMB = 'ytm-thumbnail-cover img, ytm-compact-thumbnail img, yt-thumbnail-view-model img';
  const frames = new Map(); // "frame's name, video's id" -> address of the frame, null if there is none, or a promise while looking
  const swapped = new WeakMap(); // an <img> -> { original, shown, name: the frame's name it was chosen by }
  // Cards whose picture could not be judged yet (it is not in the page, or has no
  // address yet): the look at all cards tries these again.
  const unsettled = new WeakSet();

  function loads(url) {
    return new Promise((resolve) => {
      const img = new Image();
      // YouTube answers for a picture it does not have with a grey 120x90 placeholder.
      img.onload = () => resolve(img.naturalWidth > 120);
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }

  // Which size a picture's file is. A picture that a channel is trying out has a longer
  // name, as "hqdefault_custom_2": that one is of the size "hqdefault".
  function sizeOf(name) {
    return Object.keys(LARGEST).find((size) => name === size || name.startsWith(`${size}_`)) || '';
  }

  // How wide a card's picture is shown, in CSS pixels; 0 if that cannot be told. Measured
  // once for each card, and again after the layout may have changed (refit, below).
  let widths = new WeakMap();
  function shownWidth(el, img) {
    let width = widths.get(el);
    if (width === undefined) {
      width = img ? Math.round(img.getBoundingClientRect().width) : 0;
      if (width) widths.set(el, width);
    }
    return width || 0;
  }

  async function frameOf(id, names) {
    for (const name of names) {
      const url = `https://i.ytimg.com/vi/${id}/${name}.jpg`;
      if (await loads(url)) return url;
    }
    return null;
  }

  // YouTube gives a picture its address only when the card comes near the screen, and
  // whether a video has a frame is known only after asking for it (0.05 to 0.6 seconds,
  // measured). Without more care every card would show YouTube's picture first and the
  // frame a moment later: a flicker all down the feed. So:
  //  - the frame of a card that is coming near is asked for before YouTube gives the
  //    card's picture its address (by the size YouTube last chose for a card of that
  //    build, and how wide this card's picture is shown), so that it is known in time and
  //    goes in at once;
  //  - where it is not known in time, YouTube's picture is kept unseen until it is: the
  //    card shows its empty box for that moment, as with any picture that loads slowly.
  //    m-feeds.js has the style rule for the mark below; the rule ends the wait by itself
  //    after 3 seconds, whatever happens here (the picture YouTube chose shows then, and the
  //    frame takes its place when it comes: two pictures one after the other, so the wait
  //    is long enough to make that rare).
  const HELD = 'ytc-frame-wait';
  const hold = (img, on) => { if (img.hasAttribute(HELD) !== on) img.toggleAttribute(HELD, on); };
  const sizeSeen = new Map(); // a card's element name -> the size YouTube last chose for such a card
  const ahead = new WeakMap(); // a card whose picture has no address yet -> its video's id
  const asked = new WeakMap(); // a card -> the frame (its key) it is waiting for

  // Ask for a frame, once; the card is looked at again when the answer is in.
  function ask(key, id, names, el) {
    let frame = frames.get(key);
    if (frame === undefined) {
      frame = frameOf(id, names).then((url) => { frames.set(key, url); });
      frames.set(key, frame);
    }
    if (!el || typeof frame === 'string' || frame === null || asked.get(el) === key) return;
    asked.set(el, key);
    frame.then(() => {
      if (asked.get(el) === key) asked.delete(el);
      if (el.isConnected) look(el); // the frame is known now: this card gets it at once
    });
  }

  // Cards that come within two screens of what is showing.
  const near = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      near.unobserve(el);
      const id = ahead.get(el);
      ahead.delete(el);
      const size = sizeSeen.get(el.localName);
      if (id && size && (calmThumbs || calmThumbsSubs)) {
        const names = framesFor(size, shownWidth(el, el.querySelector(THUMB)));
        ask(`${names[0]} ${id}`, id, names, null);
      }
    }
  }, { rootMargin: '200% 0px' }) : null;

  function lookAhead(el, id) {
    if (!near || ahead.get(el) === id) return;
    ahead.set(el, id);
    near.observe(el);
  }

  function noLookAhead(el) {
    if (!near || !ahead.has(el)) return;
    ahead.delete(el);
    near.unobserve(el);
  }

  // A card that is not read yet (YouTube gives a card its data a moment after drawing it)
  // can have its picture already: that picture waits unseen too, until the card is read
  // and it is known whether a frame takes its place.
  function holdEarly(el) {
    if (!(calmThumbs || calmThumbsSubs) || NO_FACE.has(el.localName)) return;
    if (calmThumbs !== calmThumbsSubs && !(el.closest(SUBS_PAGE) ? calmThumbsSubs : calmThumbs)) return;
    const img = el.querySelector(THUMB);
    if (img && !swapped.has(img) && PICTURE.test(img.getAttribute('src') || '')) hold(img, true);
  }

  function calmThumb(el, facts, on) {
    const img = el.querySelector(THUMB);
    const wanted = on && facts.video && facts.id && !facts.short && !facts.live && !facts.upcoming;
    if (!img) {
      if (wanted) {
        unsettled.add(el); // its picture is not in the page yet
        lookAhead(el, facts.id);
      } else {
        noLookAhead(el);
      }
      return;
    }
    let src = img.getAttribute('src') || '';
    const mine = swapped.get(img);
    if (!wanted) {
      if (mine && src === mine.shown) img.setAttribute('src', mine.original);
      swapped.delete(img);
      unsettled.delete(el);
      noLookAhead(el);
      hold(img, false);
      return;
    }
    // A frame put here earlier is still in place. It stays, unless the card is shown in
    // another size by now (other videos in a row, the phone turned): then the frame of
    // the right size is looked for by the picture YouTube chose, as remembered, and the
    // one in place keeps showing until that is known.
    const kept = !!mine && src === mine.shown;
    if (kept) src = mine.original;
    const m = PICTURE.exec(src);
    if (!m || m[1] !== facts.id) {
      unsettled.add(el); // no address yet, or not this video's picture
      hold(img, false);
      if (!src) lookAhead(el, facts.id);
      return;
    }
    unsettled.delete(el);
    noLookAhead(el);
    const size = sizeOf(m[2]);
    if (!size) { // a picture of a kind not known here: left as it is
      hold(img, false);
      return;
    }
    sizeSeen.set(el.localName, size);
    const names = framesFor(size, shownWidth(el, img));
    if (kept && mine.name === names[0]) return; // still as left here
    const key = `${names[0]} ${facts.id}`;
    const frame = frames.get(key);
    if (frame === null) { // this video has no frames (of this size or smaller): what shows stays
      hold(img, false);
      return;
    }
    if (typeof frame === 'string') {
      swapped.set(img, { original: src, shown: frame, name: names[0] });
      img.setAttribute('src', frame);
      hold(img, false);
      return;
    }
    if (!kept) hold(img, true);
    ask(key, facts.id, names, el);
  }

  // The layout may have changed (other settings, the phone turned): every card's picture
  // is measured again, a moment later, when the page has taken its new shape, and a frame
  // that is now too small or too large for its place is exchanged.
  let refitTimer = 0;
  function refit() {
    if (refitTimer) clearTimeout(refitTimer);
    refitTimer = setTimeout(() => {
      refitTimer = 0;
      widths = new WeakMap();
      if (!(calmThumbs || calmThumbsSubs)) return;
      for (const el of document.querySelectorAll(CARDS)) {
        const last = seen.get(el);
        if (!last || last.facts.ad || NO_FACE.has(el.localName)) continue;
        const on = calmThumbs === calmThumbsSubs ? calmThumbs : (el.closest(SUBS_PAGE) ? calmThumbsSubs : calmThumbs);
        try { calmThumb(el, last.facts, on); } catch (error) { /* one card must not stop the others */ }
      }
    }, 500);
  }

  // ---- marking the cards ----

  const SUBS_PAGE = 'ytm-browse[ytc-page="subscriptions"]';

  const mark = (el, name, on) => { if (el.hasAttribute(name) !== on) el.toggleAttribute(name, on); };
  const seen = new WeakMap(); // a card -> { data, round, facts } of the last look at it

  // `passing` is true for the look at all cards that follows changes in the page: a card
  // that has the same data as before is then done with at once. A look at one card for
  // a reason (it is new, something changed inside it) also checks what the card shows.
  // An ad gets back whatever "calm" changed on it before it was known to be an ad (its
  // label can be drawn after the card): its own title and its own picture.
  function uncalm(el) {
    if (NO_FACE.has(el.localName)) return;
    const holder = plainText(el.querySelector(TITLE[el.localName]));
    if (holder) calmTitle(holder, false);
    calmThumb(el, AD, false);
  }

  // One card that cannot be read (YouTube changed its data) must not stop the others.
  // Said once.
  let lookFailed = false;
  function look(el, passing) {
    try {
      return lookCard(el, passing);
    } catch (error) {
      if (!lookFailed) console.error('YT Customizer (cards):', error);
      lookFailed = true;
      return undefined;
    }
  }

  function lookCard(el, passing) {
    if (!cardsWanted()) return;
    const data = dataOf(el);
    if (!data && !inAd(el)) {
      // Nothing is known about it yet, not even whether it is an ad: it is left alone.
      // (An ad that is known by the name of the element it sits in needs no data: it is
      // marked as an ad at once, below.)
      waitFor(el);
      holdEarly(el);
      return;
    }
    const last = seen.get(el);
    let facts = null;
    if (last && last.data === data && last.round === round) {
      facts = last.facts; // nothing has changed: the marks are right as they are
      // ...unless the card turns out to be an ad only now: its label ("Sponsored") can be
      // drawn a moment after the card itself. Then every other mark comes off.
      if (!facts.ad && inAd(el)) {
        facts = AD;
        seen.set(el, { data, round, facts });
        for (const name of ['ytc-watched', 'ytc-live', 'ytc-upcoming', 'ytc-members', 'ytc-short', 'ytc-blocked']) mark(el, name, false);
        mark(el, 'ytc-ad', true);
        uncalm(el);
        return;
      }
      if (passing) return;
    } else {
      facts = factsOf(el, data);
      seen.set(el, { data, round, facts });
      mark(el, 'ytc-ad', facts.ad);
      mark(el, 'ytc-watched', facts.watched >= watchedFrom);
      mark(el, 'ytc-live', facts.live);
      mark(el, 'ytc-upcoming', facts.upcoming);
      mark(el, 'ytc-members', facts.members);
      mark(el, 'ytc-short', facts.short);
      const blocked = facts !== NOTHING && !facts.ad && isBlocked(facts);
      mark(el, 'ytc-blocked', blocked);
      mark(el, 'ytc-read', true); // last: only now are the marks above right
      if (blocked) learn(facts.channel);
    }
    // What a card shows: YouTube can write a title or a picture's address again at any
    // time; with "calm" on, such a change inside a card brings a look at that card.
    if (facts.ad) {
      uncalm(el);
      return;
    }
    if (NO_FACE.has(el.localName)) return;
    if (calmTitles || undoTitles) {
      const holder = plainText(el.querySelector(TITLE[el.localName]));
      if (holder) calmTitle(holder, calmTitles);
    }
    if (calmThumbs || calmThumbsSubs || undoThumbs) {
      // The Subscriptions page has a switch of its own: there the user chose the channels.
      const on = calmThumbs === calmThumbsSubs ? calmThumbs : (el.closest(SUBS_PAGE) ? calmThumbsSubs : calmThumbs);
      calmThumb(el, facts, on);
    }
  }

  // ---- cards without data ----
  // YouTube puts a card in the page first, drawn and all, and gives the element its data
  // a moment later (0.03 to 0.45 seconds, measured 2026-12), with no change in the page
  // that could be noticed. So an element that has no data yet is asked again every few
  // moments, until it has. m-feeds.js keeps a card unseen for that moment where a rule
  // could hide it, so that a blocked video does not show first and vanish then.
  const WAIT_STEP = 40; // ms between two tries
  const WAIT_MAX = 5000; // ms after which an element is given up
  const waiting = new Map(); // an element -> since when it is waited for
  const gaveUp = new WeakMap(); // an element -> the address showing when it was given up
  let waitTimer = 0;

  function waitFor(el) {
    if (waiting.has(el) || gaveUp.get(el) === location.pathname) return;
    waiting.set(el, performance.now());
    if (!waitTimer) waitTimer = setTimeout(askAgain, WAIT_STEP);
  }

  function askAgain() {
    waitTimer = 0;
    const now = performance.now();
    let page = false;
    for (const [el, since] of waiting) {
      const isPage = el.localName === PAGE;
      if (!el.isConnected) {
        waiting.delete(el);
      } else if (isPage ? dataFor(el) : dataOf(el)) {
        waiting.delete(el);
        if (isPage) page = true;
        else look(el);
      } else if (now - since > WAIT_MAX) {
        waiting.delete(el);
        gaveUp.set(el, location.pathname);
      }
    }
    if (page) lookAtPage();
    if (waiting.size) waitTimer = setTimeout(askAgain, WAIT_STEP);
  }

  // ---- what page this is ----
  // Home, Subscriptions and a channel's page are all drawn by one element, <ytm-browse>,
  // and nothing on it says which of them it is showing. The address does, at once:
  const PAGE = 'ytm-browse';
  const PATHS = [
    [/^\/$/, 'home'],
    [/^\/feed\/subscriptions\/?$/, 'subscriptions'],
    [/^\/feed\/subscriptions\/shorts\/?$/, 'subshorts'], // the newest Shorts of the subscriptions, as a grid
    [/^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)(\/|$)/, 'channel'],
  ];
  const kindOfPath = (path) => (PATHS.find(([form]) => form.test(path)) || [])[1] || '';
  // and so does the page's data, a moment later: the name YouTube asked its server for
  // (Home is "FEwhat_to_watch"), or the facts about a channel. It is used for an address
  // that is in none of the forms above.
  const FEEDS = { FEwhat_to_watch: 'home', FEsubscriptions: 'subscriptions' };

  const tabsOf = (data) => {
    const tabs = data.contents && data.contents.singleColumnBrowseResultsRenderer && data.contents.singleColumnBrowseResultsRenderer.tabs;
    return Array.isArray(tabs) ? tabs : null;
  };
  const channelMeta = (data) => (data && data.metadata && data.metadata.channelMetadataRenderer) || null;

  function kindOfData(data) {
    if (channelMeta(data)) return 'channel';
    const context = data.responseContext || {};
    for (const service of Array.isArray(context.serviceTrackingParams) ? context.serviceTrackingParams : []) {
      for (const p of Array.isArray(service.params) ? service.params : []) {
        if (p.key === 'browse_id' && FEEDS[p.value]) return FEEDS[p.value];
      }
    }
    // The same name is on the page's only tab.
    const tabs = tabsOf(data);
    const tab = tabs && tabs.length === 1 && tabs[0].tabRenderer;
    return (tab && FEEDS[tab.tabIdentifier]) || '';
  }

  // The element stays when the site moves to another page, and for a moment it still has
  // the data of the page before. So its data counts only if it is not the data it had
  // when the address last changed - or if it is plainly the data of the channel whose
  // address is showing.
  let pathSeen = location.pathname;
  const dataBefore = new WeakMap(); // a page element -> the data it had when the address changed

  const lower = (text) => { try { return decodeURIComponent(text).toLowerCase(); } catch { return text.toLowerCase(); } };

  function isChannelShowing(meta) {
    const m = /^\/(@[^/]+|(?:channel|c|user)\/[^/]+)/.exec(location.pathname);
    if (!m) return false;
    const showing = lower(m[1]);
    if (showing === handleOf(pathOf(meta.vanityChannelUrl)) || showing === `channel/${str(meta.externalId).toLowerCase()}`) return true;
    // An address of an older kind ("/c/name", "/user/name"): the page's data may name it.
    return [meta.vanityChannelUrl, meta.channelUrl, ...(Array.isArray(meta.ownerUrls) ? meta.ownerUrls : [])]
      .some((url) => lower(pathOf(url)).replace(/^\/|\/$/g, '') === showing);
  }

  function dataFor(page) {
    const data = dataOf(page);
    if (!data) return null;
    if (dataBefore.get(page) !== data) return data;
    const meta = channelMeta(data);
    return meta && isChannelShowing(meta) ? data : null;
  }

  function notePath() {
    if (location.pathname === pathSeen) return;
    pathSeen = location.pathname;
    for (const page of document.querySelectorAll(PAGE)) dataBefore.set(page, dataOf(page));
  }

  // While the site is moving to another page the address is the new one already, but the
  // old page can still be showing (0.2 seconds, measured). A page keeps its mark for that
  // time, so that the old page is not drawn by the new page's rules. The site says when
  // it starts to move and when it has finished; if the end is never said, 3 seconds is it.
  const MOVE_MAX = 3000;
  let moving = 0; // when the site began to move; 0: it is not moving
  const marked = new WeakSet(); // page elements that got their mark at least once

  function markPages() {
    notePath();
    const hold = moving && performance.now() - moving < MOVE_MAX;
    for (const page of document.querySelectorAll(PAGE)) {
      const data = dataFor(page);
      if (!data) waitFor(page);
      if (hold && marked.has(page)) continue;
      marked.add(page);
      let kind = kindOfPath(location.pathname);
      if (!kind && data) {
        try { kind = kindOfData(data); } catch { kind = ''; }
      }
      if ((page.getAttribute('ytc-page') || '') === kind) continue;
      if (kind) page.setAttribute('ytc-page', kind);
      else page.removeAttribute('ytc-page');
    }
  }

  // The "Shorts" tab of a channel's page, found by where it leads (its name is translated).
  // The tabs on the screen are in the order of the tabs in the page's data; where their
  // number differs, the page is not built as expected and no tab is marked.
  const TAB_BUTTONS = '.single-column-browse-results-tabs yt-tab-shape';

  function markTabs() {
    for (const page of document.querySelectorAll('ytm-browse[ytc-page="channel"]')) {
      const data = dataFor(page);
      const tabs = data && tabsOf(data);
      const buttons = page.querySelectorAll(TAB_BUTTONS);
      const fits = !!tabs && tabs.length === buttons.length;
      buttons.forEach((button, i) => {
        const tab = fits && (tabs[i].tabRenderer || tabs[i].expandableTabRenderer);
        const url = str(tab && tab.endpoint && tab.endpoint.commandMetadata && tab.endpoint.commandMetadata.webCommandMetadata && tab.endpoint.commandMetadata.webCommandMetadata.url);
        mark(button, 'ytc-shorts-tab', /\/shorts$/.test(url));
      });
    }
  }

  // ---- what is not a search result ----
  // Between the results of a search YouTube puts ads and shelves of other things (Shorts,
  // albums, "People also watched", a big card about an artist...). m-feeds.js can draw a
  // red bracket beside them. They are found by their names, so that a build of an ad or a
  // shelf nobody has seen yet is marked too. (Marked only: this extension hides no ads.)
  const SEARCH_ENTRIES = 'ytm-search ytm-section-list-renderer>lazy-list>*,ytm-search ytm-item-section-renderer>lazy-list>*';
  const SHELF_NAME = /shelf|card-list|carousel|watch-card/;
  const sorted = new WeakSet(); // entries looked at already: an element's name never changes

  function markExtras() {
    if (!document.querySelector('ytm-search')) return;
    for (const el of document.querySelectorAll(SEARCH_ENTRIES)) {
      if (sorted.has(el)) continue;
      sorted.add(el);
      const kind = AD_NAME.test(el.localName) ? 'ad' : SHELF_NAME.test(el.localName) ? 'shelf' : '';
      if (kind) el.setAttribute('ytc-extra', kind);
    }
  }

  // ---- whose page this is ----
  // For the settings' "Block this channel": the channel of the page showing (a channel's
  // page, or a video), written on <html> for m-content.js to pass on.
  // The player of the video page; the small player that previews a video inside a card
  // has the same id, but never sits here.
  const MAIN_PLAYER = '#player-container-id #movie_player';
  let hereKey = ''; // the page the answer below belongs to
  let hereNow = null; // the answer

  function noteChannelHere() {
    let here = null;
    let key = '';
    try {
      if (location.pathname === '/watch') {
        // The video is the one in the address. What the player knows is used only if it
        // is about that very video (while an ad plays, the player may know the ad).
        const id = new URLSearchParams(location.search).get('v') || '';
        key = `video ${id}`;
        if (id && key === hereKey) {
          if (hereNow) learn(hereNow); // asked already; but the block list may be a new one
          return;
        }
        const player = id && document.querySelector(MAIN_PLAYER);
        const response = player && player.getPlayerResponse && player.getPlayerResponse();
        const details = response && response.videoDetails;
        const more = response && response.microformat && response.microformat.playerMicroformatRenderer;
        if (details && details.videoId === id && str(details.channelId).startsWith('UC')) {
          here = { id: details.channelId, handle: handleOf(pathOf(more && more.ownerProfileUrl)), name: str(details.author) };
        }
      } else {
        const page = document.querySelector('ytm-browse[ytc-page="channel"]');
        const meta = page && channelMeta(dataFor(page));
        key = `channel ${meta ? meta.externalId : ''}`;
        if (meta && str(meta.externalId).startsWith('UC')) here = { id: meta.externalId, handle: handleOf(pathOf(meta.vanityChannelUrl)), name: str(meta.title) };
      }
    } catch {
      here = null;
    }
    hereKey = here ? key : '';
    hereNow = here;
    const text = here ? JSON.stringify(here) : '';
    if ((root.getAttribute('data-ytc-here') || '') !== text) {
      if (text) root.setAttribute('data-ytc-here', text);
      else root.removeAttribute('data-ytc-here');
    }
    // Here a channel shows with its id, handle and name together.
    if (here) learn(here);
  }

  // ---- when to look ----
  // New cards are looked at as soon as they are in the page, and so is a card in which
  // something changed. (Most new cards have no data yet at that time: those are asked
  // again, see "cards without data".) That covers every case seen so far. As a safety
  // net every change in the page is also followed by a look at all cards; a card whose
  // data is still the same costs next to nothing then, but on a long page there are
  // hundreds of them, so this look comes once a second at most.

  // What goes by the page's own data.
  function lookAtPage() {
    markPages();
    markTabs();
    noteChannelHere();
  }

  // What is not a card. Cheap: a few questions to the page.
  function lookAround() {
    lookAtPage();
    markExtras();
    calmWatchTitle();
  }

  let lastCards = 0; // when all cards were last looked at

  function lookAtCards() {
    lastCards = performance.now();
    for (const el of document.querySelectorAll(CARDS)) look(el, !unsettled.has(el));
    undoTitles = false;
    undoThumbs = false;
  }

  // Everything, at once: settings or lists have changed.
  function lookAll() {
    lookAround();
    lookAtCards();
  }

  const SOON = 150; // ms after a change in the page: the look around
  const CARDS_EVERY = 1000; // ms at least between two looks at all cards
  let soon = 0;
  let later = 0;

  function lookSoon() {
    if (!soon) {
      soon = setTimeout(() => {
        soon = 0;
        lookAround();
      }, SOON);
    }
    if (!later) {
      later = setTimeout(() => {
        later = 0;
        lookAtCards();
      }, Math.max(SOON, lastCards + CARDS_EVERY - performance.now()));
    }
  }

  // The players redraw their clocks and bars all the time, and nothing in them is a card:
  // the player of the video page, the one that previews a video inside a card, and the
  // Shorts player.
  const BUSY = '.html5-video-player,#player-container-id,ytm-video-preview,#player-shorts-container';

  const observer = new MutationObserver((records) => {
    let outside = false;
    let lastCard = null;
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!target || target.closest(BUSY)) continue;
      if (!outside) {
        outside = true;
        markPages(); // first, so that the style rules for the new page hold before it is drawn
      }
      const card = target.closest(CARDS);
      if (card && card !== lastCard) {
        lastCard = card;
        look(card);
      }
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches(CARDS)) look(node);
        if (node.firstElementChild) for (const el of node.querySelectorAll(CARDS)) look(el);
      }
    }
    if (outside) lookSoon();
  });

  // Text and pictures are watched only while "calm" is on: only then does it matter when
  // YouTube writes a title or a picture's address again.
  function watch() {
    const calm = calmTitles || calmThumbs || calmThumbsSubs;
    observer.observe(root, calm
      ? { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src'] }
      : { childList: true, subtree: true });
  }

  readSettings();
  readLists();
  document.addEventListener('ytc-settings', () => { readSettings(); watch(); lookAll(); refit(); });
  // (Only a new width changes how wide a picture is shown: a browser's own bar sliding
  // in or out changes the height alone.)
  let widthNow = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === widthNow) return;
    widthNow = window.innerWidth;
    refit();
  });
  document.addEventListener('ytc-lists', () => { readLists(); lookAll(); });
  // The mobile site's own signs that it starts to move to another page, and has finished.
  window.addEventListener('state-navigatestart', () => { moving = performance.now(); });
  window.addEventListener('state-navigateend', () => {
    moving = 0;
    markPages(); // at once: the new page is in, and must be drawn by its own rules
    lookSoon();
  });
  watch();
})();
