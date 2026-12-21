// YouTube's mobile site (m.youtube.com): the bar of buttons at the bottom, and where the logo leads.
// Runs in the page's own world, like page-guide.js on the desktop site.
//
// The mobile site is not built like the desktop one: its page is drawn by YouTube's own
// drawing code straight from the data, and an element only carries a copy of that data (in
// its "data" property). Handing an element changed data, as page-guide.js does, changes
// nothing here. So this script works on the page itself, and as little as it can:
//
// The bottom bar. With "bottom bar" switched on in the settings, the bar shows the buttons
// the user chose, in the order of the settings.
//   - YouTube's own buttons (Home, Shorts, Subscriptions, You) are never rebuilt or moved.
//     Each is only given a name (the ytc-bar-id attribute), read from its data. The style
//     rules of m-watch.js then show, hide and order the buttons by these names.
//   - A button YouTube's bar does not have (Sub Shorts, History, Playlists, Watch Later,
//     Liked videos; signed out also Subscriptions) is a copy of one of YouTube's own
//     buttons with another picture, title and address. Because it is the same element with
//     the same class names, YouTube's own style rules draw it, in light and dark alike.
//     A tap on it opens its page the way a tap on any link of the site does: inside the
//     site, with no page load.
//
// The logo. With "Logo opens Subscriptions" switched on, a tap on the YouTube logo is
// caught before YouTube's own code sees it, and the Subscriptions page is opened instead.
//
// Settings arrive from m-content.js in the data-ytc-settings attribute of <html>.
//
// This depends on how YouTube's mobile pages were built in 2026-12. If the bar is not
// built as expected, it is left exactly as YouTube made it and flagged (ytc-bar-off), so
// the settings page can say so.
(() => {
  'use strict';

  if (window.__ytcmBarScript) return;
  window.__ytcmBarScript = true;

  const root = document.documentElement;

  const APP = 'ytm-app'; // the root element of the mobile site
  const BAR = 'ytm-pivot-bar-renderer'; // the bottom bar; YouTube takes it away on video pages and Shorts
  const ITEM = 'ytm-pivot-bar-item-renderer'; // one button of it; carries YouTube's data for the button
  const TAB = '.pivot-bar-item-tab'; // inside a button: the part that is tapped; says in aria-selected whether its page is showing
  const TITLE = '.pivot-bar-item-title'; // inside a button: its words
  const ICON = 'c3-icon'; // a picture; every button has two
  const ICON_PLAIN = 'icon-state-outline'; // attribute of the picture for "not selected"
  const ICON_SELECTED = 'icon-state-filled'; // attribute of the picture for "selected"
  const LOGO = 'ytm-home-logo'; // the YouTube logo in the top bar
  const LOGO_BUTTON = '.mobile-topbar-header-endpoint'; // the button that holds the logo's picture
  const LOGO_PICTURE = '.mobile-topbar-logo'; // the picture itself

  const EXTRA = 'ytc-bar-extra'; // attribute of a button made here

  let on = false; // the bottom bar is switched on in the settings
  let wanted = []; // names of the buttons to show, in order
  let logoToSubs = false; // the logo opens Subscriptions

  function readSettings() {
    try {
      const raw = root.getAttribute('data-ytc-settings');
      const all = (raw && JSON.parse(raw)) || {};
      const bar = (all.phone && all.phone.bar) || {};
      on = bar.on === true;
      wanted = Array.isArray(bar.show) ? bar.show.filter((id) => typeof id === 'string') : [];
      logoToSubs = all.logoToSubs === true;
    } catch {
      on = false;
      wanted = [];
      logoToSubs = false;
    }
  }

  // ---- opening a page inside the site ----
  // YouTube's own code handles a tap on any link to one of its pages by loading that page
  // into the one that is open. A link made here, and "tapped" at once, gets the same
  // treatment. (Should YouTube ever stop doing that, the browser simply follows the link.)
  function open(address) {
    const link = document.createElement('a');
    link.href = address;
    link.hidden = true;
    (document.querySelector(APP) || document.body).appendChild(link);
    link.click();
    link.remove();
  }

  // ---- the pictures of the buttons made here ----
  // Drawn for this extension in the manner of YouTube's own: 24 by 24, lines 2 wide with
  // round ends. Each has two forms, like YouTube's: plain, and for "this page is showing".
  // A part is { d } (a line along the path d), { d, fill } (filled in as well) or
  // { d, cut } (filled in, without a line; where the path overlaps itself there is a hole).
  const WIDE = 3; // the width of the lines in the second form of a picture made of lines only
  const HISTORY = [{ d: 'M4 7.9A9 9 0 1 1 3.05 13' }, { d: 'M3.5 3.5V8H8' }, { d: 'M12 7.5V12l3 2' }];
  const PLAYLISTS = [{ d: 'M3 6h13' }, { d: 'M3 11h13' }, { d: 'M3 16h8' }, { d: 'M15.5 13.75v6.5l5.5-3.25z', fill: true }];
  const THUMB = 'M7 10.5l3.6-7.8a2.6 2.6 0 0 1 2.9 2.6V9h5.4a2 2 0 0 1 2 2.4l-1.5 7.5a2 2 0 0 1-2 1.6H7z';
  const CUFF = 'M2.5 10.5H7v10H2.5z';
  // The two lines on top of the Subscriptions picture, a little shorter: for "Sub Shorts".
  const SUBS_LINES = [{ d: 'M6.5 5.25h11' }, { d: 'M9 2h6' }];
  // How a 24 by 24 picture is made smaller to sit under those lines.
  const UNDER_LINES = 'translate(3.6 7.3) scale(0.7)';
  const PICTURES = {
    history: { plain: HISTORY, selected: HISTORY, wide: true },
    playlists: { plain: PLAYLISTS, selected: PLAYLISTS, wide: true },
    watchLater: {
      plain: [{ d: 'M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19z' }, { d: 'M12 7v5l3.5 2' }],
      selected: [{ d: 'M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21zM11 6.5h2v4.9l3.3 1.9-1 1.7-4.3-2.5z', cut: true }],
    },
    liked: {
      plain: [{ d: THUMB }, { d: CUFF }],
      selected: [{ d: THUMB, fill: true }, { d: CUFF, fill: true }],
    },
    subscriptions: {
      plain: [
        { d: 'M4 9.5h16a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 20 21H4a1.5 1.5 0 0 1-1.5-1.5V11A1.5 1.5 0 0 1 4 9.5z' },
        { d: 'M5.5 6h13' }, { d: 'M8 2.75h8' }, { d: 'M10.5 12.75v5l4.25-2.5z', fill: true },
      ],
      selected: [
        { d: 'M4 8.5h16a2.5 2.5 0 0 1 2.5 2.5v8.5A2.5 2.5 0 0 1 20 22H4a2.5 2.5 0 0 1-2.5-2.5V11A2.5 2.5 0 0 1 4 8.5zM10 12v6.5l5.5-3.25z', cut: true },
        { d: 'M5.5 5.5h13' }, { d: 'M8 2.5h8' },
      ],
    },
    you: {
      plain: [{ d: 'M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19z' }, { d: 'M12 6.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z' }, { d: 'M6.2 18.7a6.5 6.5 0 0 1 11.6 0' }],
      selected: [{ d: 'M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21zM12 5.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM5.6 18.4a7.5 7.5 0 0 1 12.8 0 8.6 8.6 0 0 1-12.8 0z', cut: true }],
    },
  };

  // ---- the buttons that can be made here ----
  // title: the words under the button (English, like the settings page; YouTube's own
  // buttons keep YouTube's words). address: the page it opens. like: the YouTube button it
  // is a copy of. picture: its picture from PICTURES; without one, the copy keeps the
  // pictures of that button, changed as `under` says.
  // here(path, list): is the page at this address the button's page?
  const BUTTONS = {
    // YouTube's grid page of the newest Shorts of the subscriptions, as in the side panel
    // of the desktop site; "Shorts" itself stays the player with the endless feed.
    // Its picture is YouTube's own Shorts picture, made smaller, under the two lines that
    // the Subscriptions picture has on top: with more than five buttons the bar shows no
    // words, and the two Shorts buttons must still be told apart.
    shortsSubs: { title: 'Sub Shorts', address: '/feed/subscriptions/shorts', like: 'shorts', under: SUBS_LINES, here: (path) => path === '/feed/subscriptions/shorts' },
    subscriptions: { title: 'Subscriptions', address: '/feed/subscriptions', like: 'home', picture: 'subscriptions', here: (path) => path === '/feed/subscriptions' },
    you: { title: 'You', address: '/feed/library', like: 'home', picture: 'you', here: (path) => path === '/feed/library' || path === '/feed/you' },
    history: { title: 'History', address: '/feed/history', like: 'home', picture: 'history', here: (path) => path === '/feed/history' },
    playlists: { title: 'Playlists', address: '/feed/playlists', like: 'home', picture: 'playlists', here: (path) => path === '/feed/playlists' },
    watchLater: { title: 'Watch Later', address: '/playlist?list=WL', like: 'home', picture: 'watchLater', here: (path, list) => path === '/playlist' && list === 'WL' },
    liked: { title: 'Liked videos', address: '/playlist?list=LL', like: 'home', picture: 'liked', here: (path, list) => path === '/playlist' && list === 'LL' },
  };

  // ---- reading YouTube's data ----

  // The name the settings use for one of YouTube's own buttons (see BAR_BUTTONS in
  // settings.js), worked out from where the button leads and never from its title, which
  // is translated. 'other' for a button not known here; such a button is always shown.
  function idOf(data) {
    const nav = (data && data.navigationEndpoint) || {};
    const page = (nav.browseEndpoint && nav.browseEndpoint.browseId) || (data && data.pivotIdentifier);
    switch (page) {
      case 'FEwhat_to_watch': return 'home';
      case 'FEsubscriptions': return 'subscriptions';
      case 'FElibrary': return 'you';
      case 'FEshorts': return 'shorts';
      default:
    }
    if (nav.reelWatchEndpoint) return 'shorts';
    return 'other';
  }

  // YouTube's own buttons in the bar, each with its name: [{ el, id }].
  // null if the bar is not built as expected.
  function ownButtons(bar) {
    const found = [];
    for (const el of bar.children) {
      if (el.hasAttribute(EXTRA)) continue;
      if (el.localName !== ITEM) {
        found.push({ el, id: 'other' }); // something else YouTube put in its bar: left alone
        continue;
      }
      if (!el.data || typeof el.data !== 'object') return null;
      found.push({ el, id: idOf(el.data) });
    }
    // Home is always there; a bar without it is not the bar this was written for.
    return found.some((b) => b.id === 'home') ? found : null;
  }

  // The parts of a button that a copy needs. null if the button is not built as expected.
  function partsOf(button) {
    const tab = button.querySelector(TAB);
    const title = button.querySelector(TITLE);
    const plain = button.querySelector(`${ICON}[${ICON_PLAIN}] svg`);
    const selected = button.querySelector(`${ICON}[${ICON_SELECTED}] svg`);
    if (!tab || !title || !plain || !selected || !tab.contains(title) || button.querySelectorAll(ICON).length !== 2) return null;
    return { tab, title, plain, selected };
  }

  // ---- making a button ----

  const SVG = 'http://www.w3.org/2000/svg';

  // One part of a picture (see PICTURES), as an element.
  function shape(part, width) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', part.d);
    path.setAttribute('fill', part.fill || part.cut ? 'currentColor' : 'none');
    if (part.cut) path.setAttribute('fill-rule', 'evenodd');
    else {
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', String(width));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
    }
    return path;
  }

  // Put a picture from PICTURES into the <svg> of a copied button, in place of YouTube's.
  function draw(svg, parts, width) {
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.replaceChildren(...parts.map((part) => shape(part, width)));
  }

  // Keep YouTube's picture in the <svg> of a copied button, smaller, and draw `parts`
  // above it. Only for a picture of the usual size; any other is left as it is.
  function drawOver(svg, parts) {
    if (svg.getAttribute('viewBox') !== '0 0 24 24') return;
    const group = document.createElementNS(SVG, 'g');
    group.setAttribute('transform', UNDER_LINES);
    group.append(...svg.childNodes);
    svg.replaceChildren(group, ...parts.map((part) => shape(part, 2)));
  }

  // A new button: a copy of one of YouTube's own (`model`), with its own picture and title.
  // The copy has none of YouTube's data or code attached; a tap is handled here.
  // null if the model is not built as expected.
  function make(id, model) {
    const spec = BUTTONS[id];
    if (!partsOf(model)) return null;
    const el = model.cloneNode(true);
    const { tab, title, plain, selected } = partsOf(el);
    el.setAttribute(EXTRA, '');
    el.setAttribute('ytc-bar-id', id);
    // YouTube's class names for one certain button ("pivot-w2w" for Home...) do not belong on the copy.
    tab.className = TAB.slice(1);
    title.className = TITLE.slice(1);
    tab.setAttribute('aria-selected', 'false');
    tab.setAttribute('aria-label', spec.title);
    const words = title.firstElementChild || title;
    words.textContent = spec.title;
    const picture = spec.picture && PICTURES[spec.picture];
    if (picture) {
      draw(plain, picture.plain, 2);
      draw(selected, picture.selected, picture.wide ? WIDE : 2);
    } else if (spec.under) {
      drawOver(plain, spec.under);
      drawOver(selected, spec.under);
    }
    el.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      open(spec.address);
    });
    return el;
  }

  // ---- the bar ----

  const extrasIn = (bar) => Array.from(bar.children).filter((el) => el.hasAttribute(EXTRA));

  // Give the bar back as YouTube made it.
  function restore(bar) {
    for (const el of extrasIn(bar)) el.remove();
    for (const el of bar.children) el.removeAttribute('ytc-bar-id');
    bar.removeAttribute('ytc-bar');
    bar.removeAttribute('ytc-bar-sel');
  }

  // Mark the copied button whose page is showing, as YouTube marks its own. Where one is
  // marked, the bar says so (ytc-bar-sel), and the rules of m-watch.js make sure that no
  // button of YouTube's looks selected beside it.
  function markSelected(bar) {
    const list = new URLSearchParams(location.search).get('list') || '';
    let any = false;
    for (const el of extrasIn(bar)) {
      const spec = BUTTONS[el.getAttribute('ytc-bar-id')];
      const tab = el.querySelector(TAB);
      if (!spec || !tab) continue;
      const here = spec.here(location.pathname, list);
      any = any || here;
      if (tab.getAttribute('aria-selected') !== String(here)) tab.setAttribute('aria-selected', String(here));
    }
    if (bar.hasAttribute('ytc-bar-sel') !== any) bar.toggleAttribute('ytc-bar-sel', any);
  }

  // Bring the bar in line with the settings: name YouTube's buttons, add the ones that are
  // wanted and missing, take away the ones made here that are no longer wanted.
  // false if the bar is not built as expected (or not yet: YouTube fills it bit by bit).
  // Every step changes the page only where something differs, so running this again (it is
  // run after every change in the bar, its own included) changes nothing more.
  function arrange(bar) {
    const own = ownButtons(bar);
    if (!own) return false;
    const model = (id) => (own.find((b) => b.id === id) || {}).el;
    // The buttons to make: wanted, known here, and not among YouTube's own.
    const missing = wanted.filter((id) => BUTTONS[id] && !own.some((b) => b.id === id));
    const there = extrasIn(bar);
    // All new buttons are made before the bar is touched: if one cannot be made, the bar
    // has not been changed by this round.
    const made = [];
    for (const id of missing) {
      if (there.some((el) => el.getAttribute('ytc-bar-id') === id)) continue;
      const from = model(BUTTONS[id].like);
      if (!from) continue; // YouTube's bar has no Shorts button to copy: no "Sub Shorts" either
      const el = make(id, from);
      if (!el) return false; // the button to copy is not complete
      made.push(el);
    }

    for (const b of own) {
      if (b.el.getAttribute('ytc-bar-id') !== b.id) b.el.setAttribute('ytc-bar-id', b.id);
    }
    for (const el of there) {
      if (!missing.includes(el.getAttribute('ytc-bar-id'))) el.remove();
    }
    if (made.length) bar.append(...made);
    markSelected(bar);
    if (!bar.hasAttribute('ytc-bar')) bar.setAttribute('ytc-bar', '');
    return true;
  }

  // YouTube puts a button into the bar first and fills it (its parts, its data) a moment
  // later, and nothing in the page tells when the data has arrived. So a bar that is not
  // as expected is looked at again by the clock, soon at first and then less often (after
  // so many milliseconds; about six seconds in all), before it is given up and flagged.
  // During the first of these looks (the first three quarters of a second) the buttons are
  // kept out of sight (ytc-bar-wait, with a rule of m-watch.js), so that YouTube's own row
  // of buttons does not flash up before the chosen one each time a page loads.
  const LOOK_AFTER = [50, 100, 200, 400, 800, 1600, 3200];
  const UNSEEN_LOOKS = 4;
  let looks = 0; // how often the clock has looked again at this bar
  let lookingAgain = 0; // the clock's timer, while one is set

  function lookAgain() {
    lookingAgain = 0;
    looks++;
    tend();
  }

  function tendBar(bar) {
    if (!bar.querySelector(ITEM)) return; // not filled yet
    let ok = false;
    if (on) {
      try {
        ok = arrange(bar);
      } catch {
        ok = false;
      }
    }
    if (ok) looks = 0;
    else restore(bar);
    const waiting = on && !ok && looks < LOOK_AFTER.length;
    if (waiting && !lookingAgain) lookingAgain = setTimeout(lookAgain, LOOK_AFTER[looks]);
    const unseen = waiting && looks < UNSEEN_LOOKS;
    if (bar.hasAttribute('ytc-bar-wait') !== unseen) bar.toggleAttribute('ytc-bar-wait', unseen);
    // Still being looked at: the settings page does not call that a failure yet.
    if (bar.hasAttribute('ytc-bar-trying') !== waiting) bar.toggleAttribute('ytc-bar-trying', waiting);
    // "It should be arranged, but could not be": the settings page shows this. (Signed out
    // the bar is arranged just the same, so this never means "sign in first".)
    if (on && !ok && !waiting) bar.setAttribute('ytc-bar-off', 'changed');
    else bar.removeAttribute('ytc-bar-off');
  }

  // ---- keeping up with YouTube ----
  // YouTube takes the bar away on a video page and builds a new one afterwards, and it
  // redraws parts of it when the page changes. So the app's element (its own children
  // only) and the bar (a handful of elements) are watched, and every change is looked at.
  let app = null;
  let watchedBar = null;
  const observer = new MutationObserver(() => tend());

  function tend() {
    const nowApp = document.querySelector(APP);
    const bar = document.querySelector(BAR);
    if (nowApp !== app || bar !== watchedBar) {
      observer.disconnect();
      app = nowApp;
      watchedBar = bar;
      looks = 0;
      if (app) observer.observe(app, { childList: true });
      if (bar) observer.observe(bar, { childList: true, subtree: true });
    }
    if (bar) tendBar(bar);
    // For the settings page: this script is running and listens for taps on the logo.
    if (root.hasAttribute('ytc-logo') !== logoToSubs) root.toggleAttribute('ytc-logo', logoToSubs);
  }

  // ---- the logo ----
  // Is this element the logo, or a part of it? (The logo's button is looked for by its
  // own name as well, in case YouTube does not put it inside <ytm-home-logo> everywhere.)
  function inLogo(el) {
    if (!el || !el.closest) return false;
    if (el.closest(LOGO)) return true;
    const button = el.closest(LOGO_BUTTON);
    return !!button && !!button.querySelector(LOGO_PICTURE);
  }

  // The window hears a tap before anything in the page does. A tap on the logo is stopped
  // there, so YouTube's own code (which would open Home) never sees it.
  window.addEventListener('click', (event) => {
    if (!logoToSubs || event.defaultPrevented || !inLogo(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    open('/feed/subscriptions');
  }, true);

  function settingsChanged() {
    readSettings();
    looks = 0;
    tend();
  }

  function pageChanged() {
    looks = 0;
    tend();
  }

  readSettings();
  document.addEventListener('ytc-settings', settingsChanged);
  document.addEventListener('DOMContentLoaded', tend);
  // YouTube's own signs that it has moved to another page (the second: back and forward).
  window.addEventListener('state-navigateend', pageChanged);
  window.addEventListener('popstate', () => setTimeout(pageChanged, 0));
  tend();
})();
