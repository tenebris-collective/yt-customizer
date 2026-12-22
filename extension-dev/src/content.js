// Content script (extension side). Reads the settings and passes them to YouTube's page:
//  - to page.js, which makes YouTube's own layout code use the chosen number of videos per row,
//  - to page-guide.js, which rearranges the side panel and changes where the logo leads, and
//  - as plain style rules: a fallback for any grid page.js could not take over, the
//    finishing touches for a side panel page-guide.js has rearranged, the hiding of the
//    parts of YouTube the user switched off, the "All subscriptions" page as a grid, the
//    marks around ads and added shelves in search results, search results as a grid, and
//    what happens to the videos page-cards.js has marked (watched, live, blocked...).
//  - to page-cards.js and page-player.js, together with the lists (blocked channels and
//    words, the speed kept for a channel).
(() => {
  'use strict';

  const { YTC } = globalThis;
  const root = document.documentElement;

  const BROWSE = {
    home: 'ytd-browse[page-subtype="home"]',
    subscriptions: 'ytd-browse[page-subtype="subscriptions"]',
    channel: 'ytd-browse[page-subtype="channels"]',
  };
  // Shorts are laid out by a different number; leave their items alone.
  const NOT_SHORTS = ':not([is-shorts-grid]):not([is-slim-media]):not(.ytdRichItemRendererIsSlimMedia):not(.ytdRichItemRendererIsShortsGridSlimMedia)';

  let styleEl = null;

  function fallbackCss(perRow) {
    let css = '';
    for (const page of Object.keys(BROWSE)) {
      const n = perRow[page];
      if (!n) continue;
      // Only where page.js is not in control: it never took hold at all (no ytc-page on <html>),
      // or it flagged this one grid (ytc-fallback) because YouTube ignored the number.
      const grids = [
        `html:not([ytc-page]) ${BROWSE[page]} ytd-rich-grid-renderer:not([is-shorts-grid])`,
        `${BROWSE[page]} ytd-rich-grid-renderer[ytc-fallback]`,
      ];
      css += `${grids.join(',')}{--ytd-rich-grid-items-per-row:${n} !important}\n`;
      // YouTube removes the left margin of what it thinks is the first video of a row; even that out.
      const items = grids.map((g) => `${g}>#contents>ytd-rich-item-renderer${NOT_SHORTS}`);
      css += `${items.join(',')}{margin-left:calc(var(--ytd-rich-grid-item-margin)/2) !important}\n`;
    }
    return css;
  }

  // For a side panel that page-guide.js has rearranged (it flags the panel with ytc-guide):
  // the small print under the panel goes too. It is not part of the data page-guide.js works on.
  // The collapsed strip holds more buttons than YouTube planned for: in a low window they
  // would run off the bottom, so the strip can be scrolled (with the wheel; no scroll bar).
  // (The small print stays where the user asked for it: sidebar.footer.)
  const guideCss = (sidebar) => (sidebar.footer ? '' : 'ytd-guide-renderer[ytc-guide] #footer{display:none !important}\n')
    + 'ytd-mini-guide-renderer[ytc-guide]{overflow-y:auto !important;scrollbar-width:none;overscroll-behavior:contain}\n';

  // Parts the user switched off (settings.hide; the list of parts is in settings.js).
  // Each is taken away by style rules alone, so switching one back on shows it at once.
  //
  // The side column of a video page also holds a playlist, a live chat or an opened panel
  // (transcript, chapters...). sideInUse() finds one of those that is showing. Without the
  // recommendations and with none of those, the column would be an empty strip, so it goes
  // too, and YouTube's own layout then centres the video and lets it grow.
  // A live chat that is switched off does not count as "in use".
  const sideInUse = (noChat) => `#secondary-inner>:not(#related)${noChat ? ':not(#chat-container)' : ''}:not([hidden])>:not([hidden]):not(dom-if):not(template):not([visibility="ENGAGEMENT_PANEL_VISIBILITY_HIDDEN"])`;
  const gone = (...selectors) => `${selectors.join(',')}{display:none !important}\n`;
  // Inside a feed's grid of videos, YouTube puts blocks that run across the whole width
  // ("sections"): a shelf of Shorts, or on Subscriptions a shelf of videos it picked
  // ("Most relevant"). A section is found by the kind of shelf in it, never by its title,
  // which is translated. With the section gone, the rows of videos above and below it join
  // up, because YouTube always finishes a row before it starts a section.
  // (Measured: these :has() tests reach two steps down only and cost the browser nothing.)
  const feed = (page) => `${BROWSE[page]} ytd-rich-grid-renderer:not([is-shorts-grid])>#contents`;
  const card = (page) => `${feed(page)}>ytd-rich-item-renderer`;
  // A video anywhere in a feed: in the grid itself or in one of its shelves.
  const video = (page) => `${BROWSE[page]} ytd-rich-grid-renderer:not([is-shorts-grid]) ytd-rich-item-renderer`;
  const section = (page) => `${BROWSE[page]} ytd-rich-grid-renderer>#contents>ytd-rich-section-renderer`;
  const WITH_SHORTS = ':has(>#content>ytd-rich-shelf-renderer[is-shorts])';
  const WITH_VIDEOS = ':has(>#content>ytd-rich-shelf-renderer:not([is-shorts]))';
  // On Home the same kind of shelf holds whatever else YouTube mixes in between the videos:
  // "Breaking news", games, videos to watch again... They come and go from one load to the
  // next. A shelf with an ad in it is left alone: this extension hides no ads.
  // AD_MARKS is the one list of what shows that something on the desktop site is an ad or
  // has one inside (the ad's own elements, and the "Sponsored" labels): every rule here
  // that hides something and could meet an ad ends with NO_AD. When YouTube builds its ads
  // differently, this list is the place to add the new sign.
  const AD_MARKS = 'ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ad-badge-view-model,feed-ad-metadata-view-model,[class*="AdBadge"],.ytBadgeShapePromoted';
  const NO_AD = `:not(:has(${AD_MARKS}))`;
  // "YouTube featured" shelves are a build of their own ("Watch together", "Get more with a
  // membership"...): YouTube's own picks, not an advertiser's slot. Some loads have them,
  // most have none; the test browser never got one, so what is known comes from YouTube's
  // own element (built empty, 2026-12-21): a "YouTube featured" label (#badge, plain text),
  // a title, "Explore more", a "Show more" button, and the cards in #visible-video-container
  // (for memberships: yt-sponsorships-channel-upsell-view-model, with price badges).
  // On 2026-12-21 a membership shelf stayed with "Other shelves" switched off. The rule
  // then asked for the shelf as the direct content of a section of the grid and for no
  // sign of an ad anywhere inside. Both were guesses, so now:
  // - the shelf is taken wherever it stands on Home (its section, its cell, or alone);
  // - it stays only where it holds, or sits in, an element that nothing but an ad uses
  //   (AD_BOXES). The label signs of AD_MARKS do not count for this build: its cards
  //   carry badges of their own, and its label stands where an ad has "Sponsored".
  // shelvesStatus() below tells the popup about a shelf that still shows.
  const FEATURED = 'ytd-brand-video-shelf-renderer,ytd-brand-video-singleton-renderer';
  const MEMBER_CARD = 'yt-sponsorships-channel-upsell-view-model';
  const AD_BOXES = 'ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer';
  const NO_AD_BOX = `:not(:has(${AD_BOXES})):not(:is(${AD_BOXES}) *)`;
  const featured = (page) => [
    `${BROWSE[page]} ytd-rich-section-renderer:has(${FEATURED})${NO_AD_BOX}`,
    `${BROWSE[page]} ytd-rich-item-renderer:has(>#content>:is(${FEATURED}))${NO_AD_BOX}`,
    `${BROWSE[page]} :is(${FEATURED})${NO_AD_BOX}`,
    `${section(page)}:has(${MEMBER_CARD})${NO_AD_BOX}`,
  ];
  // A Shorts shelf outside the feeds (search results, channel pages) comes in several builds.
  const SHORTS_INSIDE = ':has(ytm-shorts-lockup-view-model,ytm-shorts-lockup-view-model-v2)';
  const HIDE_CSS = {
    // An empty Home page. Videos, shelves and the row of topic buttons go; a card or a shelf
    // that is an ad stays (this extension hides no ads). The "load more" marker goes too:
    // left in view, it would make YouTube fetch page after page that nobody sees.
    homeFeed: gone(
      `${card('home')}${NO_AD}`,
      `${section('home')}${NO_AD}`,
      ...featured('home'),
      `${feed('home')}>ytd-continuation-item-renderer`,
      `${BROWSE.home} ytd-rich-grid-renderer>#header`,
      `${BROWSE.home} ytd-ghost-grid-renderer`,
    ),
    homeShorts: gone(section('home') + WITH_SHORTS),
    homeShelves: gone(section('home') + WITH_VIDEOS + NO_AD, ...featured('home')),
    subsShorts: gone(section('subscriptions') + WITH_SHORTS),
    subsRelevant: gone(section('subscriptions') + WITH_VIDEOS),
    // page-cards.js reads what each video is and marks its card; these rules go by the marks.
    subsLive: gone(`${video('subscriptions')}[ytc-live]`),
    subsUpcoming: gone(`${video('subscriptions')}[ytc-upcoming]`),
    subsMembers: gone(`${video('subscriptions')}[ytc-members]`),
    searchShorts: gone(
      `ytd-search grid-shelf-view-model${SHORTS_INSIDE}`,
      'ytd-search ytd-reel-shelf-renderer',
      'ytd-search ytd-video-renderer[ytc-short]',
    ),
    // On a channel's page: the shelves of Shorts on its first tab, and the "Shorts" tab.
    // (One :has() cannot sit inside another, so the builds of a shelf are spelled out.)
    channelShorts: gone(
      `${BROWSE.channel} ytd-item-section-renderer:has(>#contents>ytd-reel-shelf-renderer)`,
      ...['ytd-shelf-renderer', 'grid-shelf-view-model'].flatMap((shelf) => ['ytm-shorts-lockup-view-model', 'ytm-shorts-lockup-view-model-v2']
        .map((short) => `${BROWSE.channel} ytd-item-section-renderer:has(>#contents>${shelf} ${short})`)),
      `${BROWSE.channel} ytd-rich-section-renderer${WITH_SHORTS}`,
      // (not while it is the tab that is open)
      `${BROWSE.channel} yt-tab-shape[ytc-shorts-tab]:not([aria-selected="true"])`,
    ),
    // Top left corner of the small player that starts when the pointer rests on a video:
    // "Includes paid promotion" and whatever else YouTube puts there.
    hoverLabels: gone(
      'yt-inline-player-controls .ytInlinePlayerControlsTopLeftControls',
      'yt-inline-player-controls ytm-paid-content-overlay-renderer',
      '#inline-preview-player .ytp-paid-content-overlay',
    ),
    // The last rule: the glow YouTube draws around the video is wider than the video. With
    // the video in the middle it would reach past the window's edge and add a sideways
    // scroll bar, so it is cut off at the edge (YouTube does the same in some of its layouts).
    related: (hide) => gone(
      'ytd-watch-flexy #related',
      `ytd-watch-flexy[is-two-columns_] #secondary:not(:has(${sideInUse(hide.includes('liveChat'))}))`,
    ) + 'ytd-watch-flexy #columns{overflow-x:clip !important}\n',
    // The comments under the video, the note YouTube leaves there when it shows them
    // somewhere else, and the one-comment teaser that some layouts put under the title.
    comments: gone(
      'ytd-watch-flexy ytd-comments#comments',
      'ytd-watch-flexy #comments-leave-behind',
      'ytd-watch-flexy ytd-watch-metadata #comment-teaser',
    ),
    // The grid of videos that covers the picture once a video has ended (new and old player).
    endScreen: gone(
      '.html5-video-player.ended-mode .ytp-fullscreen-grid',
      '.html5-video-player.ended-mode .html5-endscreen',
    ),
    // The chat beside (or, in the wide views, under) a live stream or a premiere.
    // In theater mode YouTube keeps a column free beside the player for the chat: it goes
    // too, so that the player takes the width (not while another panel, such as the
    // description, is open in that column).
    liveChat: gone(
      'ytd-watch-flexy #chat-container',
      'ytd-watch-flexy ytd-live-chat-frame',
      'ytd-watch-flexy[live-chat-present-and-expanded]:not(:has(ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"])) #panels-full-bleed-container',
    ),
    // YouTube's own buttons in the top bar. "Create" and the "Sign in" button of a
    // signed-out page are the same kind of element: the one that leads to the sign-in
    // page is never taken. The account picture and the signed-out "Settings" menu are
    // the same kind too: only the one with the picture goes.
    topVoice: gone('ytd-masthead #voice-search-button'),
    topCreate: gone('ytd-masthead #end #buttons>ytd-button-renderer:not(:has(a[href*="accounts.google.com"]))'),
    topBell: gone('ytd-masthead ytd-notification-topbar-button-renderer'),
    topAccount: gone('ytd-masthead ytd-topbar-menu-button-renderer:has(#avatar-btn)'),
    // The number of new notifications on the bell (new and old build of the button).
    // content.js also takes the same number off the front of the tab's title.
    notifCount: gone(
      'ytd-notification-topbar-button-renderer .ytSpecIconBadgeShapeBadge',
      'ytd-notification-topbar-button-renderer .yt-spec-icon-badge-shape__badge',
    ),
  };

  const hideCss = (hide) => hide.map((id) => (typeof HIDE_CSS[id] === 'function' ? HIDE_CSS[id](hide) : HIDE_CSS[id] || '')).join('');

  // ---- videos that page-cards.js has marked ----
  // Watched videos (Home and Subscriptions): dimmed until the pointer is on them, or gone.
  const FEEDS = ['home', 'subscriptions'];

  function watchedCss(watched) {
    const cards = FEEDS.map((page) => `${video(page)}[ytc-watched]`);
    if (watched.mode === 'hide') return gone(...cards);
    if (watched.mode !== 'dim') return '';
    return `${cards.join(',')}{opacity:0.3;transition:opacity 0.15s}\n${cards.map((c) => `${c}:hover`).join(',')}{opacity:1}\n`;
  }

  // Videos of a blocked channel, or with a blocked word in the title: gone from the feeds,
  // from search results (a blocked channel's own entry too) and from the list beside a
  // video. Only video cards ever get the mark, never an ad.
  const BLOCKED_CSS = gone(
    ...FEEDS.map((page) => `${video(page)}[ytc-blocked]`),
    'ytd-search ytd-video-renderer[ytc-blocked]',
    'ytd-search ytd-channel-renderer[ytc-blocked]',
    'ytd-search yt-lockup-view-model[ytc-blocked]',
    'ytd-watch-flexy #related yt-lockup-view-model[ytc-blocked]',
    'ytd-watch-flexy #related ytd-compact-video-renderer[ytc-blocked]',
  );

  // Blocked Shorts in a shelf of Shorts among search results: the Short's cell goes, and
  // a shelf whose every Short is blocked goes as a whole, its title with it. A shelf with
  // an ad in it is left alone, all of it (page-cards.js does not read a Short that looks
  // like an ad, either).
  const SHORTS_SHELF = 'ytd-search grid-shelf-view-model';
  const SHELF_ROW = '.ytGridShelfViewModelGridShelfRow';
  const SHELF_ITEM = '.ytGridShelfViewModelGridShelfItem';
  const BLOCKED_SHORT = ':is(ytm-shorts-lockup-view-model,ytm-shorts-lockup-view-model-v2)[ytc-blocked]';
  const NO_AD_INSIDE = NO_AD; // (the one list of ad signs, above)
  const THINNED = `${SHORTS_SHELF}:has(${BLOCKED_SHORT})${NO_AD_INSIDE}`;
  // YouTube draws each row of such a shelf as a box of its own, as many Shorts wide as fit:
  // a cell taken out would leave a hole. In a shelf that lost a Short the rows give their
  // place to their cells, which then wrap as one row that runs on, at the widths YouTube
  // gave them and with its spaces between them, so the Shorts after the hole move up.
  // (The space across is a hair under YouTube's 16px, so that rounding never pushes the
  // last Short of a full row down to the next.)
  const BLOCKED_SHORTS_CSS = gone(
    `${SHORTS_SHELF} ${SHELF_ITEM}:has(${BLOCKED_SHORT})${NO_AD_INSIDE}`,
    `${THINNED}:not(:has(:is(ytm-shorts-lockup-view-model,ytm-shorts-lockup-view-model-v2):not([ytc-blocked])))`,
  ) + `${THINNED} div:has(>${SHELF_ROW}){display:flex !important;flex-wrap:wrap;gap:24px 15.9px}\n`
    + `${THINNED} ${SHELF_ROW}:not([hidden]){display:contents !important}\n`
    + `${THINNED} ${SHELF_ITEM}{margin:0 !important}\n`;

  // Among search results, what else is a blocked channel's own: its post, the big card
  // YouTube puts on top of a search for its name, and a titled shelf ("Latest from …")
  // whose every entry is blocked. Nothing with an ad in it. A shelf's entries are the
  // children of its list (one under the other, or side by side): an entry of any kind
  // that is not blocked keeps the shelf, and so does a list built another way.
  const SHELF_DOWN = '> #dismissible > #contents > ytd-vertical-list-renderer > #items > ';
  const SHELF_ACROSS = '> #dismissible > #contents > yt-horizontal-list-renderer > #scroll-outer-container > #scroll-container > #items > ';
  const BLOCKED_SEARCH_CSS = gone(
    `ytd-search ytd-post-renderer[ytc-blocked]${NO_AD_INSIDE}`,
    `ytd-search yt-official-card-view-model[ytc-blocked]${NO_AD_INSIDE}`,
    `ytd-search ytd-shelf-renderer:has(${SHELF_DOWN}[ytc-blocked],${SHELF_ACROSS}[ytc-blocked]):not(:has(${SHELF_DOWN}:not([ytc-blocked]),${SHELF_ACROSS}:not([ytc-blocked])))${NO_AD_INSIDE}`,
  );

  // A chosen subscription group (groups-bar.js puts data-ytc-groups on <html> while there is
  // one): on the Subscriptions feed the videos and Shorts of other channels go, and a shelf
  // with nothing else in it. Between two batches, and once enough is loaded, YouTube's "load
  // more" element goes as well (ytc-groups-hold), or it would load without stopping.
  const IN_GROUP = 'html[data-ytc-groups]';
  const GROUPS_CSS = gone(
    `${IN_GROUP} ${video('subscriptions')}[ytc-offgroup]${NO_AD}`,
    `${IN_GROUP} ${section('subscriptions')}:has(ytd-rich-item-renderer[ytc-offgroup]):not(:has(ytd-rich-item-renderer:not([ytc-offgroup])))${NO_AD}`,
    `${IN_GROUP}[ytc-groups-hold] ${feed('subscriptions')}>ytd-continuation-item-renderer${NO_AD}`,
  );

  // YouTube fills a feed row by row and starts a new row for every shelf. Take single
  // videos out by a style rule and the row before each shelf comes out short. So on a feed
  // where videos can be taken out, the grid is laid out by the browser's own grid rules
  // with "dense" packing: the next videos move up into the free places. The number of
  // videos per row stays the one YouTube (or the user, through page.js) chose.
  // (`when`: only while <html> matches this)
  function denseCss(pages, when = '') {
    return pages.map((page) => [
      `${when} ${feed(page)}{display:grid !important;grid-template-columns:repeat(var(--ytd-rich-grid-items-per-row,4),minmax(0,1fr));grid-auto-flow:row dense}`,
      `${when} ${feed(page)}>ytd-rich-item-renderer{width:auto !important}`,
      `${when} ${feed(page)}>:not(ytd-rich-item-renderer){grid-column:1/-1}`,
    ].join('\n')).join('\n') + (pages.length ? '\n' : '');
  }

  // The feeds on which some rule above can take single videos out.
  function thinnedFeeds(settings, lists) {
    const blocking = lists.channels.length > 0 || lists.words.length > 0;
    const hidesWatched = settings.watched.mode === 'hide';
    const pages = [];
    if (!settings.hide.includes('homeFeed') && (blocking || hidesWatched)) pages.push('home');
    if (blocking || hidesWatched || ['subsLive', 'subsUpcoming', 'subsMembers'].some((id) => settings.hide.includes(id))) pages.push('subscriptions');
    return pages;
  }

  // ---- the "All subscriptions" page as a grid ----
  // YouTube lists the channels one under the other, each with its picture, name, handle,
  // subscriber count, description and Subscribed button. These rules lay the same items out
  // as cards in a grid: picture, name and button only, over the full width of the page.
  //
  // YouTube loads the channels in batches and puts each batch in its own stack of wrappers.
  // For the cards of all batches to run on as one grid, the outermost list becomes the grid
  // and every wrapper between it and the cards gets "display: contents" (its children take
  // its place). That only works while the page is built exactly as expected. checkChannels()
  // below looks whether it is; where it is not, it marks the page (ytc-channels-off), the
  // rules stop applying, the list stays as YouTube made it and the popup says so.
  // (A :has() test inside the rules would do the same without a script, but it makes every
  // change inside the list some fifty times slower for the browser.)
  const CHANNELS = 'ytd-browse[page-subtype="subscriptions-channels"]';
  const CHANNEL_LIST = `${CHANNELS} ytd-section-list-renderer>#contents`;
  // From the list down to a card, each one a child of the one before.
  const CHANNEL_PATH = ['ytd-item-section-renderer', '#contents', 'ytd-shelf-renderer', '#dismissible', '#contents', 'ytd-expanded-shelf-contents-renderer', '#grid-container', 'ytd-channel-renderer'];
  const CARD_IN_PLACE = `${CHANNEL_LIST}>${CHANNEL_PATH.join('>')}`;
  const CHANNELS_OK = 'html:not([ytc-channels-off])';
  const CHANNEL_GRID = `${CHANNELS_OK} ${CHANNEL_LIST}`;
  const CARD = `${CHANNELS_OK} ${CARD_IN_PLACE}`;
  const CARD_MIN = 176; // px; the Subscribed button is 162px wide
  const CARD_GAP = 16;

  function channelsCss(channels) {
    if (!channels.grid) return '';
    const n = channels.perRow;
    // As many cards in a row as asked for, but none narrower than CARD_MIN: where the
    // window is too small for that, fewer fit. (The 0.01px keeps rounding from costing a card.)
    const min = n ? `max(${CARD_MIN}px,calc((100% - ${(n - 1) * CARD_GAP}px)/${n} - 0.01px))` : '200px';
    const wrappers = CHANNEL_PATH.slice(0, -1).map((step, i) => [CHANNEL_GRID, ...CHANNEL_PATH.slice(0, i + 1)].join('>'));
    // Whatever else sits beside a wrapper or a card (empty holders, the "loading more" spinner).
    const others = CHANNEL_PATH.map((step, i) => `${[CHANNEL_GRID, ...CHANNEL_PATH.slice(0, i)].join('>')}>:not(${step})`);
    return `${[
      // the page title and the list: full width instead of a narrow middle column
      `${CHANNELS_OK} ${CHANNELS} #page-header-container.ytd-tabbed-page-header,${CHANNELS_OK} ${CHANNELS} ytd-section-list-renderer.ytd-two-column-browse-results-renderer{max-width:none !important;padding-left:24px !important;padding-right:24px !important}`,
      // "dense": the first cards of a batch fill the row the batch before left unfinished
      `${CHANNEL_GRID}{display:grid !important;grid-template-columns:repeat(auto-fill,minmax(${min},1fr));grid-auto-flow:row dense;gap:0 ${CARD_GAP}px;padding-top:24px}`,
      `${wrappers.join(',')}{display:contents !important}`,
      // those get a row of their own; the empty ones have no height, so they do not show
      `${others.join(',')}{grid-column:1/-1;margin:0 !important}`,
      // a card: everything centred, the button at the bottom so that a row's buttons line up
      `${CARD}{display:flex !important;flex-direction:column;margin:0 0 32px !important;min-width:0}`,
      `${CARD} #content-section{flex:1;flex-direction:column;align-items:center}`,
      `${CARD} #avatar-section{margin:0}`,
      `${CARD} #info-section{flex:1;flex-direction:column;align-items:center;width:100%;min-width:0}`,
      `${CARD} #main-link{flex:none;max-width:100%;min-width:0}`,
      `${CARD} #info{flex:none;max-width:100%;min-width:0;padding:12px 0 0;align-items:center}`,
      `${CARD} #channel-title{max-width:100%;margin:0}`,
      `${CARD} #channel-title #text{text-align:center !important}`,
      `${CARD} #metadata,${CARD} #description{display:none !important}`,
      `${CARD} #buttons{margin-top:auto;padding:8px 0 0;justify-content:center}`,
      `${CARD} #subscribe-button{padding:0}`,
    ].join('\n')}\n`;
  }

  // ---- search results as a grid ----
  // YouTube lists the results one under the other: picture left, text right. With a number
  // of videos per row set for search, the same items are laid out as cards in a grid:
  // picture on top, title, channel and views under it, over the full width of the page.
  // Everything that is not a single video (ads, shelves, channels, playlists) keeps a row
  // of its own, the full width, as before.
  //
  // The results arrive in batches, each in its own wrapper. As on the "All subscriptions"
  // page, the outermost list becomes the grid and the wrappers get "display: contents", so
  // that the videos of all batches run on as one grid. checkSearch() below looks whether
  // the page is built as expected; where it is not, it marks the page (ytc-search-off) and
  // the list stays as YouTube made it.
  const SEARCH_OK = 'html:not([ytc-search-off])';
  const SEARCH_LIST = 'ytd-search ytd-section-list-renderer>#contents';
  const SEARCH_BATCH = `${SEARCH_LIST}>ytd-item-section-renderer`;
  const RESULT_IN_PLACE = `${SEARCH_BATCH}>#contents>ytd-video-renderer`;
  const SEARCH_GAP = 16;

  function searchCss(n) {
    if (!n) return '';
    const list = `${SEARCH_OK} ${SEARCH_LIST}`;
    const batch = `${SEARCH_OK} ${SEARCH_BATCH}`;
    const result = `${SEARCH_OK} ${RESULT_IN_PLACE}`;
    return `${[
      // the column of results: the full width instead of a narrow middle
      `${SEARCH_OK} ytd-search ytd-two-column-search-results-renderer #primary{max-width:none !important}`,
      `${SEARCH_OK} ytd-search ytd-two-column-search-results-renderer{max-width:none !important}`,
      // "dense": the next videos fill the row that a shelf or a new batch would cut short
      `${list}{display:grid !important;grid-template-columns:repeat(${n},minmax(0,1fr));grid-auto-flow:row dense;gap:0 ${SEARCH_GAP}px}`,
      `${batch},${batch}>#contents{display:contents !important}`,
      // whatever is not a single video keeps the full width
      `${list}>:not(ytd-item-section-renderer),${batch}>:not(#contents),${batch}>#contents>:not(ytd-video-renderer){grid-column:1/-1}`,
      // a card: picture on top, text under it; the lines of description go
      `${result}{margin:0 0 24px !important;min-width:0}`,
      `${result} #dismissible{flex-direction:column !important}`,
      `${result} ytd-thumbnail{flex:none !important;width:100% !important;max-width:none !important;min-width:0 !important;margin:0 0 12px !important}`,
      `${result} .text-wrapper{width:100%;min-width:0}`,
      // the title in the size it has on the cards of a feed
      `${result} #video-title{font-size:1.6rem !important;line-height:2.2rem !important}`,
      `${result} .metadata-snippet-container,${result} .metadata-snippet-container-one-line,${result} #description-text,${result} #expandable-metadata{display:none !important}`,
    ].join('\n')}\n`;
  }

  // ---- marking what is not a search result ----
  // Between the results of a search YouTube puts ads, and shelves of other videos ("People
  // also watched", "For you", topics close to the search, a channel's latest videos...).
  // With "Mark ads and added shelves" on, each of those gets a red bracket down its left
  // side, so it can be told from the results at a glance. They are marked and nothing more:
  // this extension hides no ads.
  // The bracket is drawn in the empty strip left of the results, which is 24px wide at
  // every window size, so nothing on the page moves.
  const RESULTS = 'ytd-search ytd-item-section-renderer>#contents';
  const NOT_A_RESULT = ['ytd-ad-slot-renderer', 'ytd-shelf-renderer'].map((tag) => `${RESULTS}>${tag}`);
  const MARK_CSS = `${NOT_A_RESULT.join(',')}{position:relative !important}\n`
    + `${NOT_A_RESULT.map((s) => `${s}::before`).join(',')}{content:"";position:absolute;left:-16px;top:0;bottom:0;width:9px;box-sizing:border-box;border:3px solid #e0332b;border-right:0;border-radius:6px 0 0 6px;pointer-events:none}\n`;

  let current = null; // the settings last applied
  let lists = YTC.cleanLists(null); // blocked channels and words, speeds kept for channels

  // ---- keeping the picture as big as its frame ----
  // YouTube's player fits the picture to its frame when the window changes size and when
  // YouTube itself moves things around, not when the rules above take the side column away
  // or let it come back. So while recommendations are hidden, the frame is watched: if its
  // size changed and the picture no longer fits it, the page is told what a change of the
  // window's size would tell it, and YouTube sorts it out.

  const sideHidden = (settings) => !!settings && settings.hide.includes('related');
  let frame = null; // the player element being watched
  let fitCheck = 0;

  function pictureFits(player) {
    const video = player.querySelector('video');
    if (!video) return true;
    const p = player.getBoundingClientRect();
    const v = video.getBoundingClientRect();
    if (p.width < 2 || v.width < 2) return true; // not on screen
    // The picture keeps its shape, so it only ever fills the frame one way.
    return Math.abs(p.width - v.width) < 2 || Math.abs(p.height - v.height) < 2;
  }

  // Two frames later, so that YouTube can do it first where it does.
  function checkFitSoon() {
    if (fitCheck) return;
    fitCheck = requestAnimationFrame(() => requestAnimationFrame(() => {
      fitCheck = 0;
      const player = document.querySelector('ytd-watch-flexy #movie_player');
      if (player && !pictureFits(player)) window.dispatchEvent(new Event('resize'));
    }));
  }

  // The chat's column beside the player in theater mode was given to the player, or
  // taken back (see liveChat above): YouTube sizes the picture anew only when it hears
  // that the window changed. (There the picture's box is as tall as the player in both
  // cases, so pictureFits cannot tell.)
  const chatHidden = (settings) => !!settings && settings.hide.includes('liveChat');
  let refit = false; // one is on its way
  function refitSoon() {
    if (refit) return;
    refit = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      refit = false;
      if (document.querySelector('ytd-watch-flexy[theater][live-chat-present-and-expanded] #movie_player')) window.dispatchEvent(new Event('resize'));
    }));
  }

  const frameObserver = new ResizeObserver(() => {
    if (sideHidden(current)) checkFitSoon();
    // (the chat's column comes back while another panel is open in it, and goes again)
    if (chatHidden(current)) refitSoon();
  });

  function watchFrame() {
    const player = document.querySelector('ytd-watch-flexy #movie_player');
    if (!player || player === frame) return;
    if (frame) frameObserver.unobserve(frame);
    frame = player;
    frameObserver.observe(player);
  }

  // For the popup: how is the page that is showing in this tab being laid out?
  //   'native'  YouTube's own code is using the user's number (page.js is in control)
  //   'backup'  the style rules above had to take over
  //   'none'    no number is set for this kind of page, or it has no video grid
  function layoutStatus() {
    if (!current) return 'none';
    let status = 'none';
    for (const page of Object.keys(BROWSE)) {
      if (!current.perRow[page]) continue;
      for (const grid of document.querySelectorAll(`${BROWSE[page]} ytd-rich-grid-renderer:not([is-shorts-grid])`)) {
        if (grid.offsetParent === null) continue; // a page YouTube keeps in the background
        if (!root.hasAttribute('ytc-page') || grid.hasAttribute('ytc-fallback')) return 'backup';
        if (grid.hasAttribute('ytc-per-row')) status = 'native';
      }
    }
    return status;
  }

  // For the popup: what became of the tidy side panel in this tab?
  //   'on'          the panel is rearranged
  //   'changed'     it should be, but YouTube's data was not as expected (or page-guide.js did not run)
  //   'signed-out'  it should be, but nobody is signed in
  //   'none'        it is switched off, or the panel has not been filled yet
  // The side panel, and the strip that shows while it is collapsed: those that have been filled.
  const filledPanels = () => [
    ['ytd-guide-renderer', 'ytd-guide-entry-renderer'],
    ['ytd-mini-guide-renderer', 'ytd-mini-guide-entry-renderer'],
  ].map(([panel, entry]) => document.querySelector(`${panel}:has(${entry})`)).filter(Boolean);

  function sidebarStatus() {
    if (!current || !current.sidebar.on) return 'none';
    const filled = filledPanels();
    if (!filled.length) return 'none';
    const off = filled.find((panel) => panel.hasAttribute('ytc-guide-off'));
    if (!off) return filled.some((panel) => panel.hasAttribute('ytc-guide')) ? 'on' : 'changed';
    return off.getAttribute('ytc-guide-off') === 'signed-out' ? 'signed-out' : 'changed';
  }

  // For the popup: what became of the channel grid in this tab?
  //   'on'       the "All subscriptions" page is showing as a grid
  //   'changed'  it should be, but the page is not built as expected
  //   'none'     the grid is switched off, that page is not the one showing, or it is still empty
  function channelsStatus() {
    if (!current || !current.channels.grid) return 'none';
    for (const page of document.querySelectorAll(CHANNELS)) {
      if (page.hasAttribute('hidden') || !page.querySelector('ytd-channel-renderer')) continue;
      return page.querySelector(CARD_IN_PLACE) ? 'on' : 'changed';
    }
    return 'none';
  }

  // For the popup: what became of the logo that should open Subscriptions?
  //   'on'       its address is changed
  //   'changed'  it should be, but YouTube's data was not as expected (or page-guide.js did not run)
  //   'none'     it is switched off, or there is no logo on the page yet
  function logoStatus() {
    if (!current || !current.logoToSubs) return 'none';
    const logos = Array.from(document.querySelectorAll('ytd-topbar-logo-renderer:has(a#logo)'));
    if (!logos.length) return 'none';
    if (logos.some((logo) => logo.hasAttribute('ytc-logo-off'))) return 'changed';
    return logos.some((logo) => logo.hasAttribute('ytc-logo')) ? 'on' : 'changed';
  }

  // For the popup: are Shorts really gone from the feed that is showing?
  //   'on'       yes
  //   'changed'  they are switched off for it, yet some show (YouTube put them in a new place)
  //   'none'     they are not switched off for this feed, or no feed is showing
  // Goes by links to Shorts, which stay the same however YouTube builds the feed.
  function feedsStatus() {
    if (!current) return 'none';
    for (const [page, part] of [['home', 'homeShorts'], ['subscriptions', 'subsShorts']]) {
      if (!current.hide.includes(part)) continue;
      for (const grid of document.querySelectorAll(`${BROWSE[page]} ytd-rich-grid-renderer:not([is-shorts-grid])`)) {
        if (grid.offsetParent === null) continue; // a page YouTube keeps in the background
        for (const link of grid.querySelectorAll('a[href^="/shorts/"]')) {
          if (link.getClientRects().length) return 'changed';
        }
        return 'on';
      }
    }
    return 'none';
  }

  // With "Other shelves" switched off: a shelf on Home that still shows, and why. Either
  // it has a sign of an ad (then it stays on purpose: no ad is hidden), or YouTube built
  // it in a way not known here. The popup shows this with the names of the elements, so
  // that a picture of the popup is enough to know what to change. Only names of elements
  // and classes are read, no text of the page.
  const namePart = (text) => String(text || '').replace(/[^\w.#>-]/g, '').slice(0, 90);
  const nameOf = (el) => `${el.localName}${typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`;
  function shelvesStatus() {
    if (!current || !current.hide.includes('homeShelves')) return null;
    const home = document.querySelector(`${BROWSE.home}:not([hidden])`);
    if (!home) return null;
    // Only what "Other shelves" is meant to take: shelves of videos and the featured
    // builds. (A section can also hold a notice of YouTube's, which is no shelf.)
    const left = [...home.querySelectorAll(`ytd-rich-section-renderer${WITH_VIDEOS},${FEATURED},${MEMBER_CARD}`)]
      .find((el) => el.getClientRects().length);
    if (!left) return null;
    const inside = left.matches('ytd-rich-section-renderer') ? left.querySelector(':scope>#content>*') : left;
    const signs = [];
    for (const mark of AD_MARKS.split(',')) {
      const hit = left.querySelector(mark) || left.closest(mark);
      if (hit) signs.push(namePart(nameOf(hit)));
    }
    // where it stands: the three elements around it
    const around = [];
    for (let el = inside || left, n = 0; el && n < 4; el = el.parentElement, n++) around.unshift(el.localName + (el.id ? `#${el.id}` : ''));
    return { build: namePart(around.join('>')), signs: signs.slice(0, 4) };
  }

  // Switches the grid rules off where the page is not built as they expect, and on again
  // where it is. The channels arrive a moment after the page does, so while the page is
  // still empty this looks again a few times.
  let channelsTimer = 0;
  function checkChannels(tries = 10) {
    clearTimeout(channelsTimer);
    const status = channelsStatus();
    root.toggleAttribute('ytc-channels-off', status === 'changed');
    const waiting = status === 'none' && current && current.channels.grid && document.querySelector(`${CHANNELS}:not([hidden])`);
    if (waiting && tries > 0) channelsTimer = setTimeout(checkChannels, 500, tries - 1);
  }

  // The same for search results as a grid: off where the page is not built as expected.
  //   'on'       the results are showing as a grid
  //   'changed'  they should be, but the page is not built as expected
  //   'none'     no number is set for search, or no results are showing
  function searchStatus() {
    if (!current || !current.perRow.search) return 'none';
    const page = document.querySelector('ytd-search');
    if (!page || page.hasAttribute('hidden') || !page.querySelector('ytd-video-renderer')) return 'none';
    return page.querySelector(RESULT_IN_PLACE) ? 'on' : 'changed';
  }

  let searchTimer = 0;
  function checkSearch(tries = 10) {
    clearTimeout(searchTimer);
    const status = searchStatus();
    root.toggleAttribute('ytc-search-off', status === 'changed');
    const waiting = status === 'none' && current && current.perRow.search && location.pathname === '/results';
    if (waiting && tries > 0) searchTimer = setTimeout(checkSearch, 500, tries - 1);
  }

  // ---- the number of new notifications in the tab's title ----
  // YouTube writes it in front of the title: "(3) Some video - YouTube". With the number
  // on the bell switched off, it is taken off here as well, each time YouTube writes it.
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

  // ---- what page-cards.js and page-player.js say about the page ----

  function fromPage(name) {
    try {
      const raw = root.getAttribute(name);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  // The lists go to the page scripts the same way the settings do.
  function passLists() {
    root.setAttribute('data-ytc-lists', JSON.stringify(lists));
    document.dispatchEvent(new CustomEvent('ytc-lists'));
  }

  // The rules of each feature are made on their own: one that fails leaves the others in.
  const rulesOf = (make) => {
    try {
      return make();
    } catch (error) {
      console.error('YT Customizer:', error);
      return '';
    }
  };
  function styleRules(settings) {
    return [
      () => fallbackCss(settings.perRow),
      () => guideCss(settings.sidebar),
      () => hideCss(settings.hide),
      () => channelsCss(settings.channels),
      () => searchCss(settings.perRow.search),
      () => (settings.markSearch ? MARK_CSS : ''),
      () => watchedCss(settings.watched),
      () => (lists.channels.length || lists.words.length ? BLOCKED_CSS + BLOCKED_SHORTS_CSS + BLOCKED_SEARCH_CSS : ''),
      () => denseCss(thinnedFeeds(settings, lists)),
      () => (settings.groups.on ? GROUPS_CSS + denseCss(['subscriptions'], IN_GROUP) : ''),
    ].map(rulesOf).join('');
  }

  // "YouTube opens on Subscriptions": when YouTube's first page (youtube.com itself) is
  // opened from outside, by typing the address, a bookmark or a link on another site,
  // the Subscriptions page is shown in its place. Not on a reload or on Back, and not when
  // the page was reached from a YouTube page, so Home can still be opened with YouTube's
  // own Home button. Looked at once, right after the page starts to load (a copy of this
  // script that a browser starts later in an open page leaves the page alone).
  let startLooked = false;
  function startPage(settings) {
    if (startLooked) return;
    startLooked = true;
    if (settings.start !== 'subscriptions' || location.pathname !== '/' || performance.now() > 10000) return;
    const [nav] = performance.getEntriesByType('navigation');
    if (!nav || nav.type !== 'navigate') return;
    let from = '';
    try {
      from = document.referrer ? new URL(document.referrer).hostname : '';
    } catch {
      // an address that cannot be read counts as "from outside"
    }
    if (/(^|\.)youtube\.com$/.test(from)) return;
    location.replace('/feed/subscriptions');
  }

  function apply(settings) {
    const sideChanged = sideHidden(current) !== sideHidden(settings);
    const chatChanged = chatHidden(current) !== chatHidden(settings);
    current = settings;
    startPage(settings);
    root.setAttribute('data-ytc-settings', JSON.stringify(settings));
    document.dispatchEvent(new CustomEvent('ytc-settings'));

    const css = styleRules(settings);
    if (!styleEl) {
      // (a style element left by an earlier copy of this script, after an update of the
      // extension, is taken over)
      styleEl = document.getElementById('ytc-style') || document.createElement('style');
      styleEl.id = 'ytc-style';
    }
    styleEl.textContent = css;
    if (!styleEl.isConnected) root.appendChild(styleEl);

    watchFrame();
    if (sideChanged) checkFitSoon();
    if (chatChanged) refitSoon();
    checkChannels();
    checkSearch();
    watchTitle();
  }

  function applyLists(next) {
    lists = next;
    passLists();
    if (current && styleEl) styleEl.textContent = styleRules(current);
  }

  // ---- what the page scripts ask to be remembered ----
  // They run in YouTube's world and cannot reach the extension's storage, so they ask
  // here, with an event that carries a line of JSON. Everything goes through cleanLists().

  // page-cards.js saw a blocked channel on a card and knows more about it than the list
  // does (the user typed only a name or a handle): fill in what is missing.
  document.addEventListener('ytc-learn', (event) => {
    // (the event comes from the page, where any script can send one: only what
    // cleanLists() lets through is taken, an id that looks like one and so on)
    let seen = null;
    try { seen = YTC.cleanLists({ channels: [JSON.parse(event.detail)] }).channels[0]; } catch { return; }
    if (!seen) return;
    const name = seen.name.toLowerCase();
    const channels = lists.channels.map((c) => {
      const same = (c.id && c.id === seen.id) || (c.handle && c.handle === seen.handle) || (!c.id && !c.handle && c.name.toLowerCase() === name);
      // The name as YouTube writes it replaces the one the user typed.
      return same ? { id: c.id || seen.id || '', handle: c.handle || seen.handle || '', name: seen.name || c.name || '' } : c;
    });
    if (JSON.stringify(channels) === JSON.stringify(lists.channels)) return;
    // kept here at once: a second change can come before the stored one is told back
    lists = YTC.cleanLists({ ...lists, channels });
    YTC.saveLists(lists);
  });

  // page-player.js: the user chose a speed while watching a video of this channel
  // (speed 0: back to the usual one, so the channel is forgotten).
  document.addEventListener('ytc-speed', (event) => {
    let chosen = null;
    try { chosen = JSON.parse(event.detail); } catch { return; }
    if (!chosen || typeof chosen.id !== 'string' || !/^UC[\w-]{10,}$/.test(chosen.id)) return;
    const speeds = { ...lists.speeds };
    delete speeds[chosen.id]; // a channel set again moves to the end: the oldest are dropped first
    if (chosen.speed) speeds[chosen.id] = chosen.speed;
    lists = YTC.cleanLists({ ...lists, speeds });
    YTC.saveLists(lists);
  });

  const api = globalThis.browser ?? globalThis.chrome;

  // The popup asks what state this page is in.
  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message && message.type === 'ytc-status') {
      // (each on its own: a check that fails says "changed", the others still answer)
      const ask = (check) => {
        try {
          return check();
        } catch {
          return 'changed';
        }
      };
      sendResponse({
        layout: ask(layoutStatus),
        sidebar: ask(sidebarStatus),
        channels: ask(channelsStatus),
        logo: ask(logoStatus),
        feeds: ask(feedsStatus),
        shelves: (() => { try { return shelvesStatus(); } catch { return null; } })(),
        search: ask(searchStatus),
        previews: fromPage('data-ytc-previews'), // { off, offAtLoad }: YouTube's own setting, now and when the page loaded
        here: YTC.cleanLists({ channels: [fromPage('data-ytc-here')] }).channels[0] || null, // the channel of the page showing, for "Block this channel" (cleaned: the page wrote it)
      });
    }
  });

  // A copy loaded from a folder keeps itself up to date: on every page, ask the
  // background script to look for a newer version of the files (see background.js).
  function checkForUpdate() {
    try {
      api.runtime.sendMessage({ type: 'ytc-dev-check' }).catch(() => {});
    } catch {
      // This copy of the script was left behind when the extension reloaded; the page gets the new one on its next load.
    }
  }

  YTC.load().then(apply);
  YTC.onChange(apply);
  YTC.loadLists().then(applyLists);
  YTC.onListsChange(applyLists);
  checkForUpdate();
  document.addEventListener('yt-navigate-finish', checkForUpdate);

  // The player appears with the first video page that is opened.
  document.addEventListener('yt-navigate-finish', watchFrame);
  document.addEventListener('yt-page-data-updated', watchFrame);
  // (on a page opened directly the player can come after both: a video that starts is there)
  for (const type of ['loadeddata', 'playing']) document.addEventListener(type, watchFrame, true);
  document.addEventListener('yt-player-updated', watchFrame);

  // The "All subscriptions" page or a page of search results may have been opened, or filled.
  document.addEventListener('yt-navigate-finish', () => { checkChannels(); checkSearch(); watchTitle(); });
  document.addEventListener('yt-page-data-updated', () => { checkChannels(); checkSearch(); });
  document.addEventListener('DOMContentLoaded', watchTitle);
})();
