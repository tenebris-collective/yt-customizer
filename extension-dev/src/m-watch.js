// YouTube's mobile site (m.youtube.com): style rules for the video page, and the settings button in the top bar.
// Runs on the extension's side, before m-content.js; see the top of that file for YTCM.
//
// In this file:
//  - the parts of a video page that can be switched off (recommendations, comments, the
//    shelf of games, the suggestion at the end of a video, the number on the bell), as
//    style rules;
//  - the style rules that show, hide and order the buttons of the bottom bar, once m-bar.js
//    has named them, and what became of the bar and of the logo, for the settings page;
//  - the small gear in YouTube's top bar that opens the settings.
//
// Everything here depends on how YouTube's mobile pages were built in 2026-12.
(() => {
  'use strict';

  const { YTC } = globalThis;
  const M = (globalThis.YTCM ??= {});
  M.css ??= [];
  M.status ??= {};
  M.onApply ??= [];

  const api = globalThis.browser ?? globalThis.chrome;
  const root = document.documentElement;
  let current = null; // the settings last applied

  const gone = (...selectors) => `${selectors.join(',')}{display:none !important}\n`;

  // ---- parts of the video page that are switched off (settings.hide) ----
  // Each is taken away by style rules alone, so switching one back on shows it at once.

  // Everything under the player of a video page.
  const BELOW = 'ytm-single-column-watch-next-results-renderer';
  // The recommended videos under a video come in a few blocks like this one, each with a
  // list (<lazy-list>) of cards.
  const RELATED = `${BELOW} ytm-item-section-renderer[section-identifier="related-items"]`;
  // What such a list holds that is a recommendation: videos, playlists, mixes, a shelf of
  // Shorts, YouTube's note about recommendations ("Recommendations not quite right?"), and
  // the marker that makes YouTube load more of them.
  // An ad comes as an element of its own kind, which is not in this list, so the rules
  // below can never match one: this extension hides no ads.
  const RECOMMENDED = [
    'ytm-video-with-context-renderer',
    'ytm-compact-video-renderer',
    'ytm-compact-playlist-renderer',
    'ytm-compact-radio-renderer',
    'ytm-reel-shelf-renderer',
    '.feed-nudge-wrapper',
    'ytm-continuation-item-renderer',
  ];
  // To be sure twice: the names and labels of ads that YouTube's own style sheets for this
  // page know (and two names the desktop site uses). Nothing that is one of these, or has
  // one inside, is hidden.
  // (The same names and labels as in m-feeds.js, and the mark m-cards.js gives an ad.)
  const AD_MARKS = [
    'ad-slot-renderer',
    'ytm-ad-slot-renderer',
    'ytm-in-feed-ad-layout-renderer',
    'ytm-promoted-video-renderer',
    'ytm-compact-promoted-video-renderer',
    'ytm-promoted-sparkles-web-renderer',
    'ytm-promoted-sparkles-text-search-renderer',
    'ytm-companion-slot',
    '[ytc-ad]',
    'ad-badge-view-model',
    'feed-ad-metadata-view-model',
    '[class*="AdBadge"]',
    '.badge-style-type-ad',
    '.ytBadgeShapePromoted',
    '[data-type="BADGE_STYLE_TYPE_AD"]',
  ];
  // (Not to be used inside another ":has()": browsers do not allow one in another.)
  const NO_AD = `:not([ytc-ad]):not(:has(${AD_MARKS.join(',')}))`;
  // The block that shows a teaser of the comments under the title; a tap on it opens the
  // comments. YouTube builds it as a "carousel" that could hold teasers of other kinds too.
  const TEASER = 'yt-comment-teaser-carousel-item-view-model';
  // The panel the comments open in, and the list of comments inside it.
  const COMMENTS_PANEL = 'ytm-engagement-panel-section-list-renderer.engagement-panel-comments-section';

  // A card of one of YouTube's small games ("Playables"), as on its games page.
  const GAME = 'mini-game-card-view-model';

  // A link that opens YouTube's own Android app.
  const APP_LINK = 'a[href^="intent:"][href*="com.google.android.youtube"]';

  const HIDE_CSS = {
    // The recommendations go card by card. A block goes as a whole only when it is built
    // as expected (one list and nothing else) and nothing but recommendations is in the
    // list, so the page shows no empty hole; a block with anything else in it, an ad for
    // one, stays, with that in it. With the "load more" marker gone, YouTube also stops
    // fetching more recommendations that nobody would see. The row of topic buttons above
    // the recommendations has nothing left to filter, so it goes too.
    related: gone(
      ...RECOMMENDED.map((kind) => `${RELATED}>lazy-list>${kind}${NO_AD}`),
      `${RELATED}:has(>lazy-list):not(:has(>:not(lazy-list))):not(:has(>lazy-list>:not(${RECOMMENDED.join(',')})))${NO_AD}`,
      `${BELOW} .related-chips-slot-wrapper${NO_AD}`,
    ),
    // The teaser of the comments: its whole block where the block holds nothing else, the
    // teaser alone where it does. Then two older builds of the same thing, which YouTube's
    // own style sheet for this page still knows. Last, the comments inside their panel:
    // the panel itself stays, with its title and its close button, because YouTube hides
    // the rest of the page while a panel is open; taken away whole, it would leave the
    // user with an empty page and no way back. (Not on Shorts, as on the desktop site.)
    comments: gone(
      `${BELOW} ytm-item-section-renderer:has(${TEASER}):not(:has(yt-carousel-item-view-model~yt-carousel-item-view-model))${NO_AD}`,
      `${BELOW} yt-carousel-item-view-model:has(${TEASER})`,
      `${BELOW} ytm-comments-entry-point-header-renderer`,
      `${BELOW} ytm-comment-section-renderer`,
      `body:not(.page-shorts) ${COMMENTS_PANEL} .engagement-panel-content-wrapper>ytm-section-list-renderer`,
    ),
    // YouTube's shelf of small games under a video ("Watch and play", with a "Play"
    // button on each card). It shows only now and then, and never showed signed out while
    // this was written, so it is known by the game cards in it and not by its own name:
    // whatever stands in a list under the player and holds game cards goes, and the block
    // around it where that is the only thing in the block. Last, the shelves YouTube's
    // page data can hold game cards in, should one stand outside a list.
    watchGames: gone(
      `${BELOW} lazy-list>:has(${GAME})${NO_AD}`,
      `${BELOW} ytm-item-section-renderer:has(>lazy-list>:only-child ${GAME}):not(:has(>:not(lazy-list)))${NO_AD}`,
      `${BELOW} :is(ytm-rich-section-renderer,ytm-rich-shelf-renderer,ytm-shelf-renderer,ytm-horizontal-card-list-renderer,grid-shelf-view-model):has(${GAME})${NO_AD}`,
    ),
    // When a video ends and autoplay is on, the mobile player shows the next video with a
    // countdown ("Up next in 8") and the buttons "Cancel" and "Play now". The picture and
    // title of that video go; the countdown and the two buttons stay, because they are how
    // the user stops autoplay. (With autoplay off the mobile player shows no suggestions.)
    endScreen: gone('#player-control-overlay player-endscreen .ytwPlayerEndscreenCountdownContainer'),
    // The mobile site showed no live chat on a live stream in 2026-12 (signed out), so
    // there is nothing to take away. (m-video.js can add one: phone.liveChat.)
    liveChat: '',
    // YouTube's "Open App" button in the top bar: a link that hands the page over to
    // YouTube's own Android app. It is known by where the link leads, not by its words,
    // so the "Sign in" button that can sit in the same place is never taken. First the
    // box around it, so no empty space stays; then the button alone, should the box
    // change.
    openApp: gone(
      `ytm-mobile-topbar-renderer .mobile-topbar-header-sign-in-button:has(${APP_LINK}):not(:has(a:not(${APP_LINK})))`,
      `ytm-mobile-topbar-renderer ytm-button-renderer:has(>${APP_LINK})`,
    ),
    // The number of new notifications on the bell in the top bar (new and old build of
    // the badge, as on the desktop site). Further down, the same number is taken off the
    // front of the page's title as well. Written without having seen it: the bell shows
    // only to a signed-in user.
    notifCount: gone(
      'ytm-mobile-topbar-renderer .ytSpecIconBadgeShapeBadge',
      'ytm-mobile-topbar-renderer .yt-spec-icon-badge-shape__badge',
    ),
  };

  const hideCss = (hide) => hide.map((id) => HIDE_CSS[id] || '').join('');

  // ---- the bottom bar ----
  // m-bar.js names every button of the bar (ytc-bar-id), adds the ones YouTube does not
  // have, and flags the bar (ytc-bar) once all that is done. Only then do these rules
  // apply, so a bar that m-bar.js could not arrange looks exactly as YouTube made it.
  const BAR = 'ytm-pivot-bar-renderer';
  const ARRANGED = `${BAR}[ytc-bar]`;
  const BAR_TITLE = '.pivot-bar-item-title'; // the words under a button
  const BAR_TAB = '.pivot-bar-item-tab'; // the part of a button that is tapped
  // Up to this many buttons keep their words. More of them would not fit a phone's width
  // (the longest, "Subscriptions", needs about 70px; six buttons on a 412px screen get
  // 68px each), so from six on the bar shows pictures only.
  const WITH_TITLES = 5;
  // Out of sight, but still read out by a screen reader.
  const UNSEEN = 'position:absolute !important;width:1px !important;height:1px !important;padding:0 !important;margin:0 !important;overflow:hidden !important;clip-path:inset(50%) !important';

  function barCss(bar) {
    if (!bar.on) return '';
    // For a moment after a page has loaded, m-bar.js is still waiting for YouTube to fill
    // the bar (ytc-bar-wait). The buttons are kept out of sight for that moment, so that
    // YouTube's own row does not flash up before the chosen one.
    const waiting = `${BAR}[ytc-bar-wait]>*{visibility:hidden !important}\n`;
    // No button chosen at all: no bar.
    if (!bar.show.length) return waiting + gone(ARRANGED);
    const all = YTC.BAR_BUTTONS.map((b) => b.id);
    const hidden = all.filter((id) => !bar.show.includes(id));
    let css = waiting + bar.show.map((id, i) => `${ARRANGED}>[ytc-bar-id="${id}"]{order:${i + 1}}\n`).join('');
    // A button of YouTube's that m-bar.js does not know is always shown, after the others.
    css += `${ARRANGED}>[ytc-bar-id="other"]{order:${all.length + 1}}\n`;
    if (hidden.length) css += gone(...hidden.map((id) => `${ARRANGED}>[ytc-bar-id="${id}"]`));
    if (bar.show.length > WITH_TITLES) css += `${ARRANGED} ${BAR_TAB}{position:relative}\n${ARRANGED} ${BAR_TITLE}{${UNSEEN}}\n`;
    // While the page of a button made by m-bar.js is showing (ytc-bar-sel), none of
    // YouTube's own buttons may look selected as well: they show their plain picture.
    const own = `${ARRANGED}[ytc-bar-sel]>:not([ytc-bar-extra]) ${BAR_TAB}[aria-selected="true"]`;
    css += gone(`${own} c3-icon[icon-state-filled]`) + `${own} c3-icon[icon-state-outline]{display:block !important}\n`;
    return css;
  }

  // For the settings page: what became of the bottom bar in this tab?
  //   'on'          the bar shows the chosen buttons
  //   'changed'     it should, but the bar was not built as expected (or m-bar.js did not run)
  //   'none'        it is switched off, or this page has no bar (a video page, Shorts)
  M.status.bar = (settings) => {
    if (!settings.phone.bar.on) return 'none';
    const bar = document.querySelector(`${BAR}:has(ytm-pivot-bar-item-renderer)`);
    if (!bar) return 'none';
    if (bar.hasAttribute('ytc-bar-off')) return 'changed';
    // ytc-bar-trying: m-bar.js is still waiting for YouTube to fill the bar after a page load.
    return bar.hasAttribute('ytc-bar') || bar.hasAttribute('ytc-bar-trying') ? 'on' : 'changed';
  };

  // ---- the logo ----
  const TOPBAR = 'ytm-mobile-topbar-renderer';
  const TOPBAR_ROW = '.mobile-topbar-header'; // says in data-mode what kind of page the bar is drawn for
  const LOGO = 'ytm-home-logo,.mobile-topbar-logo'; // the logo's element, or its picture

  // For the settings page: what became of the logo that should open Subscriptions?
  //   'on'       a tap on it opens Subscriptions (m-bar.js is listening: ytc-logo on <html>)
  //   'changed'  it should, but m-bar.js did not run, or Home's top bar has no logo any more
  //   'none'     it is switched off, or this page's top bar shows no logo
  M.status.logo = (settings) => {
    if (!settings.logoToSubs) return 'none';
    const row = document.querySelector(`${TOPBAR} ${TOPBAR_ROW}`);
    if (!row || row.getAttribute('data-mode') === 'searching') return 'none';
    if (!row.querySelector(LOGO)) return location.pathname === '/' ? 'changed' : 'none';
    return root.hasAttribute('ytc-logo') ? 'on' : 'changed';
  };

  // ---- the settings button ----
  // A small gear in YouTube's top bar, left of the search button: on a phone it is the way
  // into the settings. It is built like YouTube's own search button (a <button> with the
  // class "icon-button" and a <c3-icon> picture in it), so YouTube's own style rules give
  // it the colours of the bar it sits in, light or dark, and on a video page.
  // It shows wherever the top bar has a search button: Home, Subscriptions, "You", a
  // channel, a playlist, a video page. It does not show on a page of search results (there
  // the bar is the search field, which needs the room), while a search is being typed, or
  // on Shorts.
  const TOPBAR_BUTTONS = '.mobile-topbar-header-content'; // the row of buttons at the right of the top bar
  const SEARCH_BUTTON = '.topbar-button-search-button';
  const GEAR = 'ytc-gear';
  const GEAR_LABEL = 'YT Customizer settings';
  // The size and padding are those of YouTube's search button (48px, with a 24px picture).
  const GEAR_CSS = `.${GEAR}{width:48px !important;height:48px !important;padding:12px !important;flex:none}\n`
    + `${TOPBAR_ROW}[data-mode="search"] .${GEAR}{display:none !important}\n`;
  // A cog with eight teeth and its hole, drawn for this extension: lines 2 wide with round
  // corners, like YouTube's own pictures.
  const COG = 'M10.39 5.29L10.77 2.68L13.23 2.68L13.61 5.29A6.9 6.9 0 0 1 15.61 6.12L17.72 4.54L19.46 6.28L17.88 8.39A6.9 6.9 0 0 1 18.71 10.39L21.32 10.77L21.32 13.23L18.71 13.61A6.9 6.9 0 0 1 17.88 15.61L19.46 17.72L17.72 19.46L15.61 17.88A6.9 6.9 0 0 1 13.61 18.71L13.23 21.32L10.77 21.32L10.39 18.71A6.9 6.9 0 0 1 8.39 17.88L6.28 19.46L4.54 17.72L6.12 15.61A6.9 6.9 0 0 1 5.29 13.61L2.68 13.23L2.68 10.77L5.29 10.39A6.9 6.9 0 0 1 6.12 8.39L4.54 6.28L6.28 4.54L8.39 6.12A6.9 6.9 0 0 1 10.39 5.29Z';
  const COG_HOLE = 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z';
  const SVG = 'http://www.w3.org/2000/svg';

  let gear = null; // the one button; made when first needed

  function makeGear() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `icon-button ${GEAR}`;
    button.setAttribute('aria-label', GEAR_LABEL);
    const icon = document.createElement('c3-icon');
    const svg = document.createElementNS(SVG, 'svg');
    for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(name, value);
    svg.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none';
    for (const d of [COG, COG_HOLE]) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    icon.appendChild(svg);
    button.appendChild(icon);
    // The settings are a page of the extension, which a web page cannot open: the
    // background script does it (see background.js).
    button.addEventListener('click', (event) => {
      if (!event.isTrusted) return; // a real click or tap, not one a script on the page made
      event.preventDefault();
      event.stopPropagation();
      try {
        api.runtime.sendMessage({ type: 'ytc-open-settings' }).catch(() => {});
      } catch {
        // This copy of the script was left behind when the extension reloaded.
      }
    });
    return button;
  }

  // Put the gear where it belongs, or take it away. Changes the page only where something
  // differs, so it can be called as often as YouTube redraws its top bar.
  function placeGear() {
    const wanted = !!current && current.phone.gear;
    // One gear only: any other is from a copy of this script that the extension left behind.
    for (const el of document.querySelectorAll(`.${GEAR}`)) {
      if (el !== gear || !wanted) el.remove();
    }
    if (!wanted) return;
    const search = document.querySelector(`${TOPBAR} ${TOPBAR_BUTTONS}>${SEARCH_BUTTON}`);
    if (!search) return; // no search button here (see above); a gear already in the bar is hidden by GEAR_CSS
    gear ??= makeGear();
    if (search.previousElementSibling !== gear) search.before(gear);
  }

  // YouTube empties and refills its top bar (when a search is typed, for one). The bar is
  // watched, and so is the app's element around it, in case the bar itself is replaced.
  let seenApp = null;
  let seenBar = null;
  const topObserver = new MutationObserver(() => watchTop());

  function watchTop() {
    const app = document.querySelector('ytm-app');
    const bar = document.querySelector(TOPBAR);
    if (app !== seenApp || bar !== seenBar) {
      topObserver.disconnect();
      seenApp = app;
      seenBar = bar;
      if (app) topObserver.observe(app, { childList: true });
      if (bar) topObserver.observe(bar, { childList: true, subtree: true });
    }
    try {
      placeGear();
    } catch (error) {
      console.error('YT Customizer:', error);
    }
  }

  // ---- the number of new notifications in the page's title ----
  // As on the desktop site: YouTube writes it in front of the title, "(3) Some video -
  // YouTube". With the number on the bell switched off, it is taken off here as well, each
  // time YouTube writes it.
  const countOff = () => !!current && current.hide.includes('notifCount');
  let titleEl = null;

  function tidyTitle() {
    if (!countOff()) return;
    const plain = document.title.replace(/^\(\d+\+?\)\s*/, '');
    if (plain !== document.title) document.title = plain;
  }

  const titleObserver = new MutationObserver(tidyTitle);

  function watchTitle() {
    const el = document.querySelector('title');
    if (el && el !== titleEl) {
      titleObserver.disconnect();
      titleEl = el;
      titleObserver.observe(el, { childList: true, characterData: true, subtree: true });
    }
    tidyTitle();
  }

  // ---- "Save", "Live chat" and the chat (made by m-video.js) ----
  // "Save" is as large as YouTube's buttons beside it. "..." goes only while "Save" stands
  // right behind it, so there is always one of the two.
  const VIDEO_CSS = `.ytc-save,.ytc-chat-button,.ytc-chat-close{border:0;background:none;color:inherit;font:inherit;padding:12px;margin:0;cursor:pointer}
.ytc-save,.ytc-chat-close{width:48px;height:48px;flex:none}
.ytc-save{margin-left:-7px}
.ytc-save svg,.ytc-chat-button svg,.ytc-chat-close svg{display:block;pointer-events:none;flex:none}
yt-overflow-menu-button-view-model:has(+.ytc-save){display:none !important}
html[ytc-saving] bottom-sheet-container{opacity:0 !important}
.ytc-chat-button{display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 32px);height:40px;margin:4px 16px 12px;padding:0;border-radius:20px;background:rgba(128,128,128,.18);font-size:14px;font-weight:500}
.ytc-chat{position:fixed;left:0;right:0;bottom:0;z-index:2000;display:flex;flex-direction:column;background:#fff;color:#0f0f0f}
.ytc-chat.ytc-dark{background:#0f0f0f;color:#f1f1f1}
.ytc-chat>div{display:flex;align-items:center;justify-content:space-between;flex:none;padding-left:16px;font-size:16px;font-weight:500}
.ytc-chat>iframe{flex:1;width:100%;min-height:0;border:0}
`;

  // ---- putting it together ----

  M.css.push((settings) => hideCss(settings.hide) + barCss(settings.phone.bar) + (settings.phone.gear ? GEAR_CSS : '') + VIDEO_CSS);

  function look() {
    watchTop();
    watchTitle();
  }

  M.onApply.push((settings) => {
    current = settings;
    look();
  });

  document.addEventListener('DOMContentLoaded', look);
  // YouTube's own sign that it has moved to another page.
  window.addEventListener('state-navigateend', look);
})();
