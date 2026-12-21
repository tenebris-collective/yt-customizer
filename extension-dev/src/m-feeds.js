// YouTube's mobile site (m.youtube.com): style rules for the feeds, search results and channel pages.
// Runs on the extension's side, before m-content.js; see the top of that file for YTCM.
//
// Everything here is done by style rules alone, so switching a setting off again shows
// YouTube's own page at once. The rules go by the names of YouTube's elements and by the
// marks m-cards.js writes on them (what page it is, what each video card is about).
//   - a number of videos in a row, on Home, Subscriptions, a channel's video tabs and in
//     search results (phone.perRow)
//   - the parts that are switched off (hide)
//   - watched videos dimmed or gone, blocked channels and words gone
//   - a red bracket beside the ads and shelves among search results (markSearch)
// No rule here hides an ad or changes one: a rule that hides names what it hides, and
// what has the mark of an ad (ytc-ad) is left out of every rule.
(() => {
  'use strict';

  const M = (globalThis.YTCM ??= {});
  M.css ??= [];
  M.status ??= {};
  M.onApply ??= [];

  // ---- YouTube's elements ----

  // The pages. <ytm-browse> draws Home, Subscriptions and channels alike; m-cards.js
  // writes on it which one it is showing.
  const PAGE = {
    home: 'ytm-browse[ytc-page="home"]',
    subscriptions: 'ytm-browse[ytc-page="subscriptions"]',
    channel: 'ytm-browse[ytc-page="channel"]',
    search: 'ytm-search',
    subshorts: 'ytm-browse[ytc-page="subshorts"]',
  };
  const WATCH = 'ytm-watch';

  // A feed is built in one of two ways.
  // As a grid: every video sits in a holder of its own, and whatever runs across the
  // whole width (a shelf) sits in a "section". The grid of a "Shorts" tab is left alone.
  const GRID = 'ytm-rich-grid-renderer:not(.is-shorts)>.rich-grid-renderer-contents';
  const HOLDER = 'ytm-rich-item-renderer';
  const SECTION = 'ytm-rich-section-renderer';
  // As a list: YouTube loads it in batches, each batch in a wrapper of its own with a
  // second list inside. Search results are built like this.
  const LIST = 'ytm-section-list-renderer>lazy-list';
  const BATCH = 'ytm-item-section-renderer';
  const BATCH_LIST = `${BATCH}>lazy-list`;
  // The marker at the end of a feed that makes YouTube load the next part.
  const MORE = 'ytm-continuation-item-renderer';

  // The three builds of a video card (see m-cards.js).
  const BIG = 'ytm-video-with-context-renderer';
  const SMALL = 'ytm-compact-video-renderer';
  const LOCKUP = 'yt-lockup-view-model';
  const CARD_KINDS = [BIG, SMALL, LOCKUP];
  const ANY_CARD = `:is(${CARD_KINDS.join(',')})`;
  const NO_AD = ':not([ytc-ad])';

  // A Short, in a shelf or alone, and the shelves made for Shorts only.
  const SHORT = 'ytm-shorts-lockup-view-model';
  const REEL_SHELF = 'ytm-reel-shelf-renderer';
  // Shelves that can hold Shorts or other things.
  const SHELVES = ['grid-shelf-view-model', 'ytm-shelf-renderer', 'ytm-rich-shelf-renderer'];
  // the box that holds the rows of a shelf of Shorts
  const SHELF_CELLS = 'grid-shelf-view-model div:has(>.ytGridShelfViewModelGridShelfRow)';
  // The names of the elements ads sit in on the mobile site. No rule below is meant to
  // match one of these; a block that has one inside is left alone as a whole. (m-cards.js
  // knows ads by more signs than these names, and marks what it finds with ytc-ad.)
  const AD_BOXES = ['ad-slot-renderer', 'ytm-ad-slot-renderer', 'ytm-in-feed-ad-layout-renderer', 'ytm-promoted-video-renderer', 'ytm-compact-promoted-video-renderer', 'ytm-promoted-sparkles-web-renderer', 'ytm-promoted-sparkles-text-search-renderer', 'ytm-companion-slot'];
  // The label every ad must show ("Sponsored"), by the names of its element (as in
  // m-cards.js), and two more names for it that YouTube's own style sheets know. A rule
  // that hides or shrinks something leaves alone whatever has such a label inside: so an
  // ad that m-cards.js has not marked (yet, or at all) is still never touched.
  const AD_LABELS = ['ad-badge-view-model', 'feed-ad-metadata-view-model', '[class*="AdBadge"]', '.badge-style-type-ad', '.ytBadgeShapePromoted', '[data-type="BADGE_STYLE_TYPE_AD"]'];
  const AD_LABEL = AD_LABELS.join(',');
  const ADS = [...AD_BOXES, '[ytc-ad]', '[ytc-extra="ad"]', ...AD_LABELS];
  // (Not to be used inside another ":has()": browsers do not allow one in another.)
  const NO_AD_INSIDE = `:not(:has(${ADS.join(',')}))`;
  const NOT_IN_AD = `:not(:is(${AD_BOXES.join(',')}) *)`;

  const gone = (...selectors) => `${selectors.join(',')}{display:none !important}\n`;
  // The videos on a page that have a mark of m-cards.js: the card, and in a grid its
  // holder too (an empty holder would leave a hole in the row).
  const video = (page, mark) => [
    `${PAGE[page]} ${ANY_CARD}[${mark}]${NO_AD}${NO_AD_INSIDE}`,
    `${PAGE[page]} ${HOLDER}:has(>${ANY_CARD}[${mark}])${NO_AD}${NO_AD_INSIDE}`,
  ];

  // ---- videos in a row ----
  // The list of videos becomes a grid of the browser's own kind with the chosen number of
  // columns. Only single videos become cells of it; an ad, a shelf, the marker at the end
  // and anything nobody has seen yet keep the full width, as before. "dense" makes later
  // videos move up into a place that a hidden video or a full row left free.
  //
  // No space is put around the grid itself, because the things with a full row must keep
  // the width YouTube gave them. The space between the cards comes from each card's own
  // sides instead.
  //
  // With 1 in a row the cards stay as YouTube makes them. From 2 they are made small:
  // picture on top with round corners, under it the title and one or two lines of small
  // print. The channel's picture goes (it would take a third of the width), and from 3
  // the "more" button goes too: the text needs the room.
  const SHAPE = {
    //   gap: between two cards, px      title, small: sizes of the title and the small print
    //   lines: of the title             menu: the "more" button stays
    //   label: how big the label on the picture is (the video's length, "LIVE"), 1 = as it was
    //   stack: the pieces of the small print go one under the other
    2: { gap: 8, title: 13, small: 11, lines: 3, menu: true, label: 1, stack: false },
    3: { gap: 6, title: 12, small: 10.5, lines: 3, menu: false, label: 0.85, stack: true },
    4: { gap: 4, title: 11, small: 10, lines: 3, menu: false, label: 0.75, stack: true },
  };
  const BELOW = 14; // px under a small card

  // The rules that make one card small. `card` is the card's own element.
  function smallCard(card, n) {
    const s = SHAPE[n];
    const side = s.gap / 2;
    const title = `font-size:${s.title}px !important;line-height:1.25 !important;max-height:none !important;-webkit-line-clamp:${s.lines} !important;margin:0 0 2px !important`;
    const small = `font-size:${s.small}px !important;line-height:1.3 !important`;
    const menu = (sel) => (s.menu
      ? `${sel}{flex:none !important;width:24px !important;height:32px !important;margin:0 -4px 0 0 !important}\n${sel} button{width:24px !important;height:32px !important;padding:0 !important}`
      : `${sel}{display:none !important}`);
    // The label keeps its corner of the picture and shrinks towards it.
    const label = (sel) => (s.label < 1 ? `${sel}{transform:scale(${s.label});transform-origin:100% 100%;margin:4px !important}` : '');
    const big = `${card}:is(${BIG})`;
    const compact = `${card}:is(${SMALL})`;
    const lockup = `${card}:is(${LOCKUP})`;
    return [
      // ("display" without "!important": a rule that hides a card must keep the last word)
      `${card}{display:block;min-width:0;margin:0 0 ${BELOW}px !important;padding:0 ${side}px !important;box-sizing:border-box}`,
      // the big build: the picture no longer runs from edge to edge
      // (YouTube keeps the side space in one place in a list and in another in a grid)
      // In a list YouTube also (a) lets the picture run 13px up under what is above it, and
      // (b) on a screen that is wider than high puts the picture on the left, 200px wide,
      // with the text beside it. A small card has no room for either: the picture stays
      // 16:9 on top, the text under it, on every screen. (In a grid YouTube does neither,
      // and these values are the ones it uses there itself.)
      `${big}>ytm-media-item{display:block !important;margin:0 !important;padding:0 !important}`,
      `${big} .media-item-thumbnail-container{padding:0 !important}`,
      // The picture's 16:9 height comes from its bottom padding alone (height 0). YouTube gives
      // that height in two ways, by build: padding on the cover (lists), or an empty first
      // box inside it (rich grids, like Subscriptions). With "height:auto" the two added up
      // and the picture was twice as tall.
      `${big} ytm-thumbnail-cover{width:auto !important;height:0 !important;min-height:0 !important;margin:0 !important;padding:0 0 56.25% !important;border-radius:8px !important}`,
      `${big} .media-item-details{flex-direction:row !important;width:auto !important;margin:6px 0 0 !important;padding:0 0 0 2px !important}`,
      `${big} .media-channel{display:none !important}`,
      `${big} .media-item-info{flex-grow:1 !important;margin:0 !important;min-width:0}`,
      `${big} .media-item-metadata{max-height:none !important;overflow:visible !important;margin:0 !important;min-width:0}`,
      `${big} .media-item-headline{${title}}`,
      `${big} ytm-badge-and-byline-renderer{${small}}`,
      // in a narrow card its small print (channel, views, age) goes one piece under the
      // other, each cut with "..." where it is too long, without YouTube's dots between
      s.stack ? `${big} ytm-badge-and-byline-renderer{display:block !important;max-height:none !important;-webkit-line-clamp:unset !important}` : '',
      s.stack ? `${big} .ytmBadgeAndBylineRendererItemByline{display:block !important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}` : '',
      s.stack ? `${big} .ytmBadgeAndBylineRendererSeparator{display:none !important}` : '',
      menu(`${big} .media-item-menu`),
      label(`${big} ytm-thumbnail-overlay-time-status-renderer`),
      // the small build: picture on top instead of on the left
      `${compact} .YtmCompactMediaItemHost{flex-direction:column !important;padding:0 !important}`,
      `${compact} .YtmCompactMediaItemImage{width:100% !important}`,
      `${compact} ytm-compact-thumbnail{width:100% !important;height:auto !important;aspect-ratio:16/9;border-radius:8px !important}`,
      `${compact} .YtmCompactMediaItemMetadata{margin:6px 0 0 !important;padding:0 0 0 2px !important;min-width:0}`,
      `${compact} .YtmCompactMediaItemMetadataContent{padding:0 !important;min-width:0}`,
      `${compact} .YtmCompactMediaItemHeadline{${title}}`,
      // its small print: one piece under the other, each cut with "..." where it is too
      // long (side by side, YouTube's dot between them, they do not fit a narrow card)
      `${compact} .YtmCompactMediaItemSubhead{max-height:none !important;-webkit-line-clamp:unset !important;${small}}`,
      `${compact} .YtmCompactMediaItemStats,${compact} .YtmCompactMediaItemByline{display:block !important;${small}}`,
      `${compact} .YtmCompactMediaItemStats::before{content:none !important}`,
      menu(`${compact} .YtmCompactMediaItemMenu`),
      label(`${compact} ytm-thumbnail-overlay-time-status-renderer`),
      // the newer build
      `${lockup} .ytLockupViewModelHost{padding:0 !important;margin:0 !important}`,
      `${lockup} yt-thumbnail-view-model{border-radius:8px !important}`,
      `${lockup} .ytLockupViewModelMetadata{margin:6px 0 0 !important;padding:0 0 0 2px !important}`,
      `${lockup} .ytLockupMetadataViewModelAvatar{display:none !important}`,
      // (YouTube keeps room for the button beside this title; it also hangs the button
      // 10px out over the card's right side, which here is the next card or the edge)
      `${lockup} .ytLockupMetadataViewModelTitle{${title}${s.menu ? '' : ';padding-right:0 !important'}}`,
      // its small print is made of pieces that each keep a size of their own; a piece
      // longer than the card is cut with "..."
      `${lockup} yt-content-metadata-view-model,${lockup} yt-content-metadata-view-model span{${small}}`,
      `${lockup} yt-content-metadata-view-model span{max-width:100%;overflow:hidden !important;text-overflow:ellipsis}`,
      // in a narrow card: one piece under the other, without YouTube's dots between them
      s.stack ? `${lockup} .ytContentMetadataViewModelMetadataRow{flex-direction:column !important;flex-wrap:nowrap !important;align-items:flex-start !important}` : '',
      s.stack ? `${lockup} .ytContentMetadataViewModelDelimiter{display:none !important}` : '',
      menu(`${lockup} .ytLockupMetadataViewModelMenuButton`),
      s.menu ? `${lockup} .ytLockupMetadataViewModelMenuButton{right:0 !important;top:-4px !important;margin:0 !important}` : '',
      label(`${lockup} yt-thumbnail-badge-view-model`),
    ].filter(Boolean).join('\n');
  }

  const columns = (n) => `display:grid !important;grid-template-columns:repeat(${n},minmax(0,1fr));grid-auto-flow:row dense;align-items:start`;

  // A feed built as a grid.
  function gridCss(page, n) {
    const grid = `${PAGE[page]} ${GRID}`;
    // A holder with one video in it, and nothing that is an ad.
    const cell = `${grid}>${HOLDER}${NO_AD}${NO_AD_INSIDE}:has(${CARD_KINDS.map((kind) => `>${kind}${NO_AD}`).join(',')})`;
    const rules = [
      `${grid}{${columns(n)}}`,
      `${grid}>*{grid-column:1/-1}`,
      // YouTube writes a width on every holder; in a cell the column sets it
      `${cell}{grid-column:auto;width:auto !important;min-width:0;margin:0 !important;padding:0 !important}`,
    ];
    if (n > 1) rules.push(smallCard(`${cell}>*`, n));
    // On a channel's tab the row of sort buttons ("Latest", "Popular") sits right above the
    // grid: small cards have no space of their own on top, so the grid gets a little.
    if (n > 1 && page === 'channel') rules.push(`${grid}{padding-top:12px !important}`);
    return `${rules.join('\n')}\n`;
  }

  // A feed built as a list of batches: the list becomes the grid, and the wrappers of
  // the batches give their place to what is in them, so that the videos of all batches
  // run on as one grid.
  function listCss(page, n) {
    const list = `${PAGE[page]} ${LIST}`;
    const cell = `${list}>${BATCH_LIST}>:is(${CARD_KINDS.join(',')})${NO_AD}${NO_AD_INSIDE}`;
    const rules = [
      `${list}{${columns(n)}}`,
      `${list}>${BATCH},${list}>${BATCH_LIST}{display:contents !important}`,
      `${list}>*,${list}>${BATCH}>*,${list}>${BATCH_LIST}>*{grid-column:1/-1}`,
      `${cell}{grid-column:auto;min-width:0}`,
      // A shelf of Shorts in such a list sizes its own cells with a script, from the width
      // of the box it sits in. A wrapper that gave its place away has no width, so the
      // cells came out 0 wide and the shelf showed as an empty band. Here the page's width
      // lays the shelf's cells out instead: two in a row on a phone held upright, as
      // YouTube does it, and as many as fit on a wider screen. (No "not an ad" test here,
      // on purpose: these rules hide nothing, and without them a cell would be 0 wide -
      // an ad in such a shelf must keep its cell like every other.)
      `${list} ${SHELF_CELLS}{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 8px;padding:12px 0 8px}`,
      `@media (min-width:600px){${list} ${SHELF_CELLS}{grid-template-columns:repeat(auto-fill,minmax(170px,1fr))}}`,
      `${list} grid-shelf-view-model .ytGridShelfViewModelGridShelfRow:not([hidden]){display:contents !important}`,
      `${list} grid-shelf-view-model .ytGridShelfViewModelGridShelfItem{width:auto !important;min-width:0;margin:0 !important}`,
    ];
    if (n > 1) rules.push(smallCard(cell, n));
    return `${rules.join('\n')}\n`;
  }

  // Home and Subscriptions get the rules for both builds (the one the page does not have
  // matches nothing). A channel's video tabs are grids; its first tab is a list of
  // shelves and stays as it is.
  const BUILDS = { home: [gridCss, listCss], subscriptions: [gridCss, listCss], channel: [gridCss], search: [listCss] };

  // The "Sub Shorts" page: a grid of Shorts, which YouTube lays out two in a row on an
  // upright phone by giving every holder half the width. Here the grid's own columns set
  // the width; a Short keeps its shape (YouTube sizes it from its width). Anything in the
  // grid that is not a holder with a Short in it (the marker that loads more, an ad)
  // keeps the full row, as YouTube has it.
  function shortsCss(n) {
    const grid = `${PAGE.subshorts} ytm-rich-grid-renderer.is-shorts>.rich-grid-renderer-contents`;
    const cell = `${grid}>${HOLDER}${NO_AD}${NO_AD_INSIDE}:has(>${SHORT})`;
    return [
      `${grid}{display:grid !important;grid-template-columns:repeat(${n},minmax(0,1fr));gap:1px;align-items:start}`,
      `${grid}>*{grid-column:1/-1}`,
      `${cell}{grid-column:auto;width:auto !important;min-width:0;margin:0 !important}`,
    ].join('\n') + '\n';
  }

  function perRowCss(perRow) {
    let css = perRow.shortsSubs >= 1 && perRow.shortsSubs <= 4 ? shortsCss(perRow.shortsSubs) : '';
    for (const page of Object.keys(BUILDS)) {
      const n = perRow[page];
      if (n >= 1 && n <= 4) css += BUILDS[page].map((build) => build(page, n)).join('');
    }
    return css;
  }

  // ---- parts that are switched off ----

  // Blocks of Shorts on a page: a section of a feed's grid, a shelf in a list (alone in
  // its batch on a channel's page: the batch goes with it), and single Shorts mixed into
  // a grid of videos.
  const shortsIn = (page) => [
    `${PAGE[page]} ${SECTION}:has(${SHORT},${REEL_SHELF})${NO_AD_INSIDE}`,
    `${PAGE[page]} ${REEL_SHELF}${NO_AD_INSIDE}`,
    ...SHELVES.map((shelf) => `${PAGE[page]} ${shelf}:has(${SHORT})${NO_AD_INSIDE}`),
    `${PAGE[page]} ${GRID}>${HOLDER}:has(>${SHORT})${NO_AD_INSIDE}`,
  ];
  // Blocks of videos YouTube puts across a feed's grid: a section with video cards in it
  // and no Shorts. (The search box and the hints YouTube shows on an empty Home are
  // sections too, and stay.)
  const VIDEOS_INSIDE = [...CARD_KINDS, 'ytm-video-card-renderer', 'ytm-brand-video-shelf-renderer', 'ytm-brand-video-singleton-renderer'].join(',');
  const shelvesIn = (page) => [`${PAGE[page]} ${SECTION}:has(${VIDEOS_INSIDE}):not(:has(${SHORT},${REEL_SHELF}))${NO_AD_INSIDE}`];
  // The single videos of a feed, in either build.
  const videosIn = (page) => [
    `${PAGE[page]} ${GRID}>${HOLDER}${NO_AD}${NO_AD_INSIDE}:has(${CARD_KINDS.map((kind) => `>${kind}${NO_AD}`).join(',')})`,
    `${PAGE[page]} ${LIST}>${BATCH_LIST}>:is(${CARD_KINDS.join(',')})${NO_AD}${NO_AD_INSIDE}`,
  ];

  // A post of a channel (text, picture or poll) in a feed.
  const POSTS = 'ytm-backstage-post-thread-renderer,ytm-backstage-post-renderer,ytm-post-renderer';

  const HIDE_CSS = {
    // An empty Home page: the videos, the shelves and the row of topic buttons go. Ads
    // stay. The "load more" marker goes too: left in view, it would make YouTube fetch
    // page after page that nobody sees.
    homeFeed: gone(
      ...videosIn('home'),
      ...shortsIn('home'),
      ...shelvesIn('home'),
      `${PAGE.home} ${GRID}>${MORE}`,
      `${PAGE.home} ${LIST}>${MORE}`,
      `${PAGE.home} ytm-rich-grid-renderer>.rich-grid-renderer-header chip-bar-view-model`,
      `${PAGE.home} ytm-feed-filter-chip-bar-renderer`,
    ),
    homeShorts: gone(...shortsIn('home')),
    // Posts sit across Home's feed as blocks of their own, without a title. On the desktop
    // site they come as a shelf, which this same switch hides there.
    homeShelves: gone(...shelvesIn('home'), `${PAGE.home} ${SECTION}:has(${POSTS})${NO_AD_INSIDE}`),
    subsShorts: gone(...shortsIn('subscriptions')),
    subsRelevant: gone(...shelvesIn('subscriptions')),
    // m-cards.js reads what each video is and marks its card; these rules go by the marks.
    subsLive: gone(...video('subscriptions', 'ytc-live')),
    subsUpcoming: gone(...video('subscriptions', 'ytc-upcoming')),
    subsMembers: gone(...video('subscriptions', 'ytc-members')),
    searchShorts: gone(
      `${PAGE.search} ${REEL_SHELF}${NO_AD_INSIDE}`,
      ...SHELVES.map((shelf) => `${PAGE.search} ${shelf}:has(${SHORT})${NO_AD_INSIDE}`),
      ...video('search', 'ytc-short'),
    ),
    // On a channel's page: the shelves of Shorts on its first tab, and the "Shorts" tab.
    channelShorts: gone(
      // (the whole batch only where the shelf is all it holds)
      `${PAGE.channel} ${BATCH}:has(>lazy-list>${REEL_SHELF}):not(:has(>lazy-list>:not(${REEL_SHELF})))${NO_AD_INSIDE}`,
      ...shortsIn('channel'),
      // (not while it is the tab that is open: whoever comes to a channel's Shorts by a
      // link sees them, with the right tab underlined)
      `${PAGE.channel} yt-tab-shape[ytc-shorts-tab]:not([aria-selected="true"])`,
    ),
  };

  const hideCss = (hide) => hide.map((id) => HIDE_CSS[id] || '').join('');

  // ---- videos that m-cards.js has marked ----
  // Watched videos (Home and Subscriptions): gone, or dimmed. A phone has no pointer to
  // rest on a card, so a dimmed card stays dimmed: the picture pale, the text still good
  // to read, and a tap on it works as on any other card.
  const FEEDS = ['home', 'subscriptions'];
  const PICTURES = 'ytm-thumbnail-cover,ytm-compact-thumbnail,yt-thumbnail-view-model';

  function watchedCss(watched) {
    const cards = FEEDS.flatMap((page) => video(page, 'ytc-watched'));
    if (watched.mode === 'hide') return gone(...cards);
    if (watched.mode !== 'dim') return '';
    const inside = (what) => cards.flatMap((c) => what.split(',').map((w) => `${c} ${w}`)).join(',');
    return `${inside(PICTURES)}{opacity:0.3 !important}\n`
      + `${inside('h3,h4,.ytLockupMetadataViewModelTitle')}{opacity:0.6 !important}\n`;
  }

  // Videos of a blocked channel, or with a blocked word in the title: gone from the
  // feeds, from search results (a blocked channel's own entry too) and from the list
  // under a video. m-cards.js never gives this mark to an ad.
  const CHANNEL_ENTRY = 'ytm-compact-channel-renderer';
  const BLOCKED_CSS = gone(
    ...FEEDS.flatMap((page) => video(page, 'ytc-blocked')),
    ...video('search', 'ytc-blocked'),
    `${PAGE.search} ${CHANNEL_ENTRY}[ytc-blocked]${NO_AD}${NO_AD_INSIDE}`,
    `${WATCH} ${ANY_CARD}[ytc-blocked]${NO_AD}${NO_AD_INSIDE}`,
  );

  // Blocked Shorts in a shelf of Shorts among search results: the Short's cell goes, and
  // a shelf whose every Short is blocked goes as a whole, its title with it. A shelf with
  // an ad in it is left alone, all of it.
  const SHELF = `${PAGE.search} grid-shelf-view-model`;
  const SHELF_ROW = '.ytGridShelfViewModelGridShelfRow';
  const SHELF_ITEM = '.ytGridShelfViewModelGridShelfItem';
  const BLOCKED_SHORT = `${SHORT}[ytc-blocked]${NO_AD}`;
  const THINNED = `${SHELF}:has(${BLOCKED_SHORT})${NO_AD_INSIDE}`;
  const BLOCKED_SHORTS_CSS = gone(
    `${SHELF} ${SHELF_ITEM}:has(${BLOCKED_SHORT})${NO_AD_INSIDE}`,
    `${THINNED}:not(:has(${SHORT}:not([ytc-blocked])))`,
  );
  // YouTube draws each row of such a shelf as a box of its own, two Shorts wide on a
  // phone: a cell taken out would leave a hole. In a shelf that lost a Short the rows give
  // their place to their cells, which then wrap as one row that runs on, at the widths
  // YouTube gave them and with its spaces, so the Shorts after the hole move up. (The space
  // across is a hair under YouTube's 8px, so that rounding never pushes the last Short of
  // a full row down to the next. With a number of results in a row set for search, the
  // rules of listCss lay these cells out already, and these are left out.)
  const CLOSE_UP_CSS = `${THINNED} div:has(>${SHELF_ROW}){display:flex !important;flex-wrap:wrap;gap:12px 7.9px;padding:12px 0}\n`
    + `${THINNED} ${SHELF_ROW}:not([hidden]){display:contents !important}\n`
    + `${THINNED} ${SHELF_ITEM}{margin:0 !important}\n`;

  // ---- cards that are not read yet ----
  // YouTube draws a card first and tells what it is a moment later (see m-cards.js), so a
  // video that is to be hidden would show for a moment and then vanish. Where a rule can
  // hide single videos, a card that m-cards.js has not read yet is therefore kept unseen:
  // its place stays, nothing moves. The wait has an end of its own: after WAIT_MS the
  // card shows whatever happened, so nothing stays unseen if m-cards.js cannot read it.
  // What sits in an ad's element never waits: it is known by that element's name, here
  // and in m-cards.js, from the first moment. (Set WAIT_MS to 0 to have no waiting at all.)
  const WAIT_MS = 700;
  const WAIT_CSS = '@keyframes ytc-unread{from{visibility:hidden}to{visibility:hidden}}\n';
  const waits = (...selectors) => `${selectors.map((s) => `${s}:not([ytc-read]):not([ytc-ad])${NOT_IN_AD}:not(:has(${AD_LABEL}))`).join(',')}{animation:ytc-unread ${WAIT_MS}ms step-end}\n`;

  function waitCss(settings, lists) {
    if (!WAIT_MS) return '';
    const blocking = lists.channels.length > 0 || lists.words.length > 0;
    const hides = (id) => settings.hide.includes(id);
    const where = [];
    if (blocking || settings.watched.mode === 'hide') where.push(`${PAGE.home} ${ANY_CARD}`);
    if (blocking || settings.watched.mode === 'hide' || hides('subsLive') || hides('subsUpcoming') || hides('subsMembers')) where.push(`${PAGE.subscriptions} ${ANY_CARD}`);
    if (blocking) where.push(`${PAGE.search} ${ANY_CARD}`, `${PAGE.search} ${CHANNEL_ENTRY}`, `${SHELF} ${SHORT}`, `${WATCH} ${ANY_CARD}`);
    return where.length ? WAIT_CSS + waits(...where) : '';
  }

  // ---- marking what is not a search result ----
  // Between the results of a search YouTube puts ads, and shelves of other things (rows
  // of Shorts, albums, "People also watched"...). With "Mark ads and added shelves" on,
  // each of those gets a red bracket down its left side, so it can be told from the
  // results at a glance. They are marked and nothing more: this extension hides no ads.
  // m-cards.js finds them by their names (ytc-extra); the names known today are listed
  // here as well, so that the bracket is there with the first drawing of the page.
  const ENTRY = `${PAGE.search} lazy-list>`;
  const NOT_A_RESULT = [
    `${ENTRY}[ytc-extra]`,
    `${ENTRY}[ytc-ad]:not([ytc-extra])`,
    ...[...AD_BOXES, ...SHELVES, REEL_SHELF, 'ytm-horizontal-card-list-renderer', 'ytm-universal-watch-card-renderer']
      .map((tag) => `${ENTRY}${tag}:not([ytc-extra])`),
  ];
  const MARK_CSS = `${NOT_A_RESULT.join(',')}{position:relative !important}\n`
    + `${NOT_A_RESULT.map((s) => `${s}::before`).join(',')}{content:"" !important;display:block !important;position:absolute !important;left:2px;top:0;bottom:0;width:9px;height:auto;box-sizing:border-box;border:3px solid #e0332b;border-right:0;border-radius:6px 0 0 6px;background:none;pointer-events:none;z-index:3}\n`
    // This shelf starts 16px in from the screen's edge: its bracket goes into that space,
    // so that it does not lie on the first picture.
    + `${ENTRY}grid-shelf-view-model::before{left:-13px !important}\n`;

  // ---- real frames as pictures ----
  // m-cards.js puts a frame from the video in place of a card's picture. For the moment
  // in which it does not know the frame yet it marks the picture, and this rule keeps
  // YouTube's own picture unseen for that moment (the card's box stays), so that the two
  // pictures do not show one after the other. The wait ends by itself after FRAME_WAIT_MS.
  // m-cards.js never marks the picture of an ad.
  const FRAME_WAIT_MS = 3000;
  const FRAME_WAIT_CSS = '@keyframes ytc-frame-wait{from{visibility:hidden}to{visibility:hidden}}\n'
    + `img[ytc-frame-wait]{animation:ytc-frame-wait ${FRAME_WAIT_MS}ms step-end}\n`;

  // ---- all rules ----

  M.css.push((settings, lists) => perRowCss(settings.phone.perRow)
    + hideCss(settings.hide)
    + watchedCss(settings.watched)
    + (lists.channels.length || lists.words.length ? BLOCKED_CSS + BLOCKED_SHORTS_CSS : '')
    + ((lists.channels.length || lists.words.length) && !(settings.phone.perRow.search >= 1) ? CLOSE_UP_CSS : '')
    + waitCss(settings, lists)
    + (settings.calm.thumbs || settings.calm.thumbsSubs ? FRAME_WAIT_CSS : '')
    + (settings.markSearch ? MARK_CSS : ''));

  // ---- for the settings page: what became of each feature on the page showing ----

  const showing = (el) => !!el && el.getClientRects().length > 0;
  const isVideoCell = (el) => !el.hasAttribute('ytc-ad') && !!el.firstElementChild && CARD_KINDS.includes(el.firstElementChild.localName) && !el.firstElementChild.hasAttribute('ytc-ad');

  // Is a list of videos laid out with n in a row? Goes by what the browser really drew:
  // a video must be as wide as the n-th part of its list.
  //   'on'       yes
  //   'changed'  videos are there, but not in the places the rules expect, or not that wide
  //   'none'     no videos showing
  function rowStatus(container, cells, strays, n) {
    if (!cells.length) return strays ? 'changed' : 'none';
    const full = container.getBoundingClientRect().width;
    const cell = cells.find(showing);
    if (!full || !cell) return 'none';
    return Math.abs(cell.getBoundingClientRect().width - full / n) <= 2 ? 'on' : 'changed';
  }

  // The page of this kind that is on the screen. (YouTube keeps pages it has shown
  // before in the document, out of sight.)
  const pageShowing = (page) => [...document.querySelectorAll(PAGE[page])].find(showing) || null;

  // The same for a page, in whichever of the two builds it has.
  function pageRows(page, n) {
    const el = pageShowing(page);
    if (!el) return 'none';
    for (const grid of el.querySelectorAll(GRID)) {
      if (!showing(grid)) continue; // the tab of a channel's page that is not open
      const holders = Array.from(grid.children).filter((c) => c.localName === HOLDER);
      const cells = holders.filter(isVideoCell);
      // a grid of other things (playlists, posts) has no videos to lay out
      const status = rowStatus(grid, cells, grid.querySelector(CARD_KINDS.join(',')) !== null, n);
      if (status !== 'none') return status;
    }
    if (!BUILDS[page].includes(listCss)) return 'none';
    const list = el.querySelector(LIST);
    if (!showing(list)) return 'none';
    const cells = Array.from(list.querySelectorAll(`:scope>${BATCH_LIST}>:is(${CARD_KINDS.join(',')})`)).filter((c) => !c.hasAttribute('ytc-ad'));
    // videos inside a shelf are not strays: a shelf keeps its full row
    const strays = Array.from(list.querySelectorAll(CARD_KINDS.join(','))).some((c) => !cells.includes(c) && !c.hasAttribute('ytc-ad') && !c.closest(`${SHELVES.join(',')},${REEL_SHELF},${SECTION},ytm-horizontal-card-list-renderer,ytm-vertical-list-renderer`));
    return rowStatus(list, cells, strays, n);
  }

  // Videos in a row on Home, Subscriptions or a channel's video tab.
  M.status.layout = (settings) => {
    for (const page of ['home', 'subscriptions', 'channel']) {
      const n = settings.phone.perRow[page];
      if (!n) continue;
      const status = pageRows(page, n);
      if (status !== 'none') return status;
    }
    return 'none';
  };

  // Search results as a grid.
  M.status.search = (settings) => {
    const n = settings.phone.perRow.search;
    return n ? pageRows('search', n) : 'none';
  };

  // Are Shorts really gone from the page showing, where they are switched off?
  //   'on'       yes
  //   'changed'  they are switched off for it, yet some show (YouTube put them in a new place)
  //   'none'     they are not switched off for this page, or it is not one of these pages
  // Goes by links to Shorts, which stay the same however YouTube builds a page. On a
  // channel's page the "Shorts" tab itself does not count: only its button is taken away.
  const SHORTS_OFF = { home: ['homeShorts', 'homeFeed'], subscriptions: ['subsShorts'], search: ['searchShorts'], channel: ['channelShorts'] };

  M.status.feeds = (settings) => {
    for (const page of Object.keys(SHORTS_OFF)) {
      if (!SHORTS_OFF[page].some((id) => settings.hide.includes(id))) continue;
      const el = pageShowing(page);
      if (!el) continue;
      for (const link of el.querySelectorAll('a[href^="/shorts/"]')) {
        if (showing(link) && !link.closest('ytm-rich-grid-renderer.is-shorts')) return 'changed';
      }
      return 'on';
    }
    return 'none';
  };
})();
