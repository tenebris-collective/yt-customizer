// Page script for the side panel and the logo (runs inside YouTube's own JavaScript world,
// like page.js).
//
// YouTube builds its side panel (the "guide") from a list of sections that its server
// sends: Home and Shorts; the subscribed channels under a "Subscriptions" title; the "You"
// buttons; "More from YouTube"; "Explore"; and so on. With "Tidy side panel" switched on,
// this script hands YouTube a rearranged copy of that list instead:
//   1. one block of buttons: Home, Shorts, Subscriptions and the "You" buttons, plus one
//      that YouTube does not have ("Sub Shorts": the Shorts of the subscriptions as a grid),
//      minus the ones the user switched off;
//   2. the subscribed channels as YouTube sent them, except that their "Subscriptions" title
//      now opens the "All subscriptions" page, and that, if the user wants it so, as many
//      of them show as fit the height of the window (YouTube shows 7). The user can also
//      switch this whole block off;
// and nothing else. YouTube then draws the panel itself with its own buttons, so they look
// and behave like the ones that were there before.
//
// The narrow strip of buttons that shows while the panel is collapsed (the "mini guide") is
// drawn from the same list. It gets a copy that holds only the block of buttons from 1.
//
// The YouTube logo is done the same way: with "Logo opens Subscriptions" switched on, the
// logo's component gets a copy of its data in which the address is the Subscriptions page.
//
// Settings arrive from content.js in the data-ytc-settings attribute of <html>.
//
// YouTube has two builds of the panel (2026-12). The older one is a list of blocks as
// described above. The newer one ("fox-layout", first seen 2026-12-21) is a single block:
// Home, Shorts, and three folding groups ("You", "Subscriptions", a "More" group that is
// folded). parts() reads either; where the two differ, the code below says `fox`.
//
// This depends on the shape of YouTube's data as it was in 2026-12. If the parts it needs
// are not found, the component is left exactly as YouTube made it and flagged (ytc-guide-off,
// ytc-logo-off), so the popup can say so. The panel was tested signed in only; signed out
// it is left alone.
(() => {
  'use strict';

  if (window.__ytcGuideScript) return;
  window.__ytcGuideScript = true;

  const GUIDE = 'ytd-guide-renderer';
  const MINI = 'ytd-mini-guide-renderer'; // the strip shown while the panel is collapsed
  const LOGO = 'ytd-topbar-logo-renderer'; // one in the top bar, one at the top of the panel

  const CHANNELS = 'channels'; // in `hidden`: the block of subscribed channels

  let tidy = false; // the tidy side panel is switched on
  let hidden = new Set(); // its buttons that are switched off, and CHANNELS if that block is
  let fill = false; // the channels fill the free height of the panel, and no more
  let extra = 0; // rows of the extension's own in the panel: the subscription groups (groups-panel.js)
  let rows = null; // how many channels that is (see "how many channels fit"); null: not known yet
  let logoToSubs = false; // the logo opens Subscriptions
  let subsTitle = ''; // YouTube's own word for "Subscriptions", once the panel's data has come

  function readSettings() {
    extra = Math.min(Math.max(Math.floor(Number(document.documentElement.getAttribute('data-ytc-panel-rows'))) || 0, 0), 100);
    try {
      const raw = document.documentElement.getAttribute('data-ytc-settings');
      const all = (raw && JSON.parse(raw)) || {};
      const side = all.sidebar || {};
      tidy = side.on === true;
      hidden = new Set(Array.isArray(side.hide) ? side.hide : []);
      fill = side.fill === true;
      logoToSubs = all.logoToSubs === true;
    } catch {
      tidy = false;
      hidden = new Set();
      fill = false;
      logoToSubs = false;
    }
  }

  // ---- reading YouTube's data ----

  // Every item in the data is an object with one key that says what it is.
  const kindOf = (item) => (item && typeof item === 'object' ? Object.keys(item)[0] : undefined);

  // YouTube's one page that shows Shorts as a grid to pick from: the newest ones from the
  // user's subscriptions. ("View all" on the Shorts shelf of the Subscriptions page leads
  // there; the address and numbers used here are that button's.)
  const SUBS_SHORTS_PAGE = 'FEsubscriptions_shorts';
  const SUBS_SHORTS_TITLE = 'Sub Shorts';

  const pageOf = (entry) => {
    const nav = entry && entry.navigationEndpoint;
    return nav && nav.browseEndpoint ? nav.browseEndpoint.browseId : undefined;
  };

  // The name the settings use for a button (see SIDEBAR_BUTTONS in settings.js), worked out
  // from where the button leads and never from its title, which is translated. undefined for
  // a button not known here; such a button is always shown.
  function idOf(entry, fromYou) {
    const page = pageOf(entry);
    switch (page) {
      case 'FEwhat_to_watch': return 'home';
      case 'FEsubscriptions': return 'subscriptions';
      case SUBS_SHORTS_PAGE: return 'shortsSubs';
      case 'FEhistory': return 'history';
      case 'FEplaylist_aggregation': return 'playlists';
      case 'VLWL': return 'watchLater';
      case 'VLLL': return 'liked';
      case 'FEdownloads': return 'downloads';
      default:
    }
    if (entry.serviceEndpoint && entry.serviceEndpoint.reelWatchEndpoint) return 'shorts';
    const nav = entry.navigationEndpoint || {};
    if (nav.urlEndpoint && /^https:\/\/studio\.youtube\.com\//.test(nav.urlEndpoint.url || '')) return 'yourVideos';
    if (fromYou && /^UC/.test(page || '')) return 'yourChannel';
    return undefined;
  }

  // The three parts needed: the block with Home in it, the subscriptions, the "You" block.
  function parts(data) {
    if (!data || !Array.isArray(data.items)) return null;
    let main = null;
    let subs = null;
    let you = null;
    for (const item of data.items) {
      const kind = kindOf(item);
      const section = item[kind];
      if (kind === 'guideSubscriptionsSectionRenderer') {
        if (!subs && section && Array.isArray(section.items)) subs = item;
        continue;
      }
      if (kind !== 'guideSectionRenderer' || !section || !Array.isArray(section.items)) continue;
      if (!main && section.items.some((x) => pageOf(x.guideEntryRenderer) === 'FEwhat_to_watch')) {
        main = item;
        continue;
      }
      if (!you) {
        // "You" is one folding group: a title that is a button itself, and the buttons under it.
        you = section.items
          .map((x) => x.guideCollapsibleSectionEntryRenderer)
          .find((x) => x && Array.isArray(x.sectionItems) && x.sectionItems.some((y) => pageOf(y.guideEntryRenderer) === 'FEhistory')) || null;
      }
    }
    return main && subs && you ? { main, subs, you } : foxParts(data);
  }

  const headOf = (group) => (group && group.headerEntry && group.headerEntry.guideEntryRenderer) || null;

  // The same three parts in the newer build: one block that holds Home and Shorts as plain
  // buttons, and folding groups for "You" (the one with History in it) and for the
  // subscriptions (the one whose title opens the Subscriptions page; its channels and its
  // "Show more" item are inside). `plain` are the buttons that stand in the block itself.
  function foxParts(data) {
    for (const item of data.items) {
      const section = item.guideSectionRenderer;
      if (!section || !Array.isArray(section.items)) continue;
      if (!section.items.some((x) => pageOf(x.guideEntryRenderer) === 'FEwhat_to_watch')) continue;
      const groups = section.items.map((x) => x.guideCollapsibleSectionEntryRenderer).filter((x) => x && Array.isArray(x.sectionItems));
      const you = groups.find((x) => x.sectionItems.some((y) => pageOf(y.guideEntryRenderer) === 'FEhistory'));
      const subsGroup = groups.find((x) => x !== you && pageOf(headOf(x)) === 'FEsubscriptions');
      if (!you || !subsGroup) return null;
      return { fox: true, main: item, plain: section.items.filter((x) => x.guideEntryRenderer), you, subsGroup };
    }
    return null;
  }

  // The title above the subscribed channels: a button that opens the Subscriptions page.
  function subscriptionsTitle(found) {
    if (found.fox) {
      const head = headOf(found.subsGroup);
      return head && head.icon && head.formattedTitle ? head : null;
    }
    for (const item of found.subs.guideSubscriptionsSectionRenderer.items) {
      const group = item.guideCollapsibleSectionEntryRenderer;
      const head = group && group.headerEntry && group.headerEntry.guideEntryRenderer;
      if (head && pageOf(head) === 'FEsubscriptions' && head.icon && head.formattedTitle) return head;
    }
    return null;
  }

  // A plain "Subscriptions" button, made from that title.
  function subscriptionsButton(found) {
    const head = subscriptionsTitle(found);
    if (!head) return null;
    const { navigationEndpoint, icon, trackingParams, formattedTitle, accessibility } = head;
    return { guideEntryRenderer: { navigationEndpoint, icon, trackingParams, formattedTitle, accessibility, isPrimary: true } };
  }

  // The title above the subscribed channels opens the same page as the Subscriptions button.
  // That button is in the top block now, so in the copy the title opens "All subscriptions"
  // (the list of channels) instead. The address is the one YouTube's own "Manage" button on
  // the Subscriptions page uses.
  // (the group itself, with the changed title; null if its title does not open Subscriptions)
  function groupToChannels(group) {
    const head = headOf(group);
    const nav = head && head.navigationEndpoint;
    if (!nav || pageOf(head) !== 'FEsubscriptions') return null;
    const meta = nav.commandMetadata || {};
    const navigationEndpoint = {
      ...nav,
      commandMetadata: { ...meta, webCommandMetadata: { ...meta.webCommandMetadata, url: '/feed/channels', rootVe: 6827 } },
      browseEndpoint: { browseId: 'FEchannels' },
    };
    return { ...group, headerEntry: { guideEntryRenderer: { ...head, navigationEndpoint } } };
  }

  function withTitleToChannels(subs) {
    const section = subs.guideSubscriptionsSectionRenderer;
    let changed = false;
    const items = section.items.map((item) => {
      const group = groupToChannels(item.guideCollapsibleSectionEntryRenderer);
      if (!group) return item;
      changed = true;
      return { guideCollapsibleSectionEntryRenderer: group };
    });
    return changed ? { guideSubscriptionsSectionRenderer: { ...section, items } } : subs;
  }

  // A button YouTube does not have: the grid page of the subscriptions' Shorts. It is made
  // from YouTube's Shorts button (the same icon), with its own title and address, and sits
  // right under it. The Shorts button itself stays what it is: the player with the endless
  // feed of recommended Shorts.
  function subsShortsButton(shorts) {
    const { serviceEndpoint, formattedTitle, accessibility, ...rest } = shorts.guideEntryRenderer;
    const navigationEndpoint = {
      commandMetadata: { webCommandMetadata: { url: '/feed/subscriptions/shorts', webPageType: 'WEB_PAGE_TYPE_BROWSE', rootVe: 6827, apiUrl: '/youtubei/v1/browse' } },
      browseEndpoint: { browseId: SUBS_SHORTS_PAGE },
    };
    if (serviceEndpoint.clickTrackingParams) navigationEndpoint.clickTrackingParams = serviceEndpoint.clickTrackingParams;
    return {
      guideEntryRenderer: {
        ...rest,
        navigationEndpoint,
        formattedTitle: { simpleText: SUBS_SHORTS_TITLE },
        accessibility: { accessibilityData: { label: SUBS_SHORTS_TITLE } },
      },
    };
  }

  // The buttons of the top block, in order, without the ones switched off.
  // null if YouTube's data is not as expected.
  function topButtons(found) {
    const button = found && subscriptionsButton(found);
    if (!button) return null;

    const buttons = [];
    const seen = new Set();
    const add = (item, fromYou) => {
      // Downloads comes wrapped. YouTube shows it always, or (not copied here) only when
      // something has been downloaded.
      const wrapped = item.guideDownloadsEntryRenderer;
      if (wrapped) {
        if (!wrapped.alwaysShow || !wrapped.entryRenderer) return;
        item = wrapped.entryRenderer;
      }
      const entry = item.guideEntryRenderer;
      const id = entry ? idOf(entry, fromYou) : undefined;
      if (id) {
        if (hidden.has(id) || seen.has(id)) return;
        seen.add(id);
      }
      buttons.push(item);
    };
    for (const item of found.fox ? found.plain : found.main.guideSectionRenderer.items) {
      add(item, false);
      const entry = item.guideEntryRenderer;
      if (entry && idOf(entry, false) === 'shorts') add(subsShortsButton(item), false);
    }
    add(button, false);
    for (const item of found.you.sectionItems) add(item, true);
    return buttons;
  }

  // The subscriptions with `count` channels showing and the rest behind "Show more".
  // (YouTube sends 7 showing and the rest inside the "Show more" item, which comes last.)
  // The block as it came if it is not built that way: with few subscriptions it is not.
  function withChannelRows(subs, count) {
    const section = subs.guideSubscriptionsSectionRenderer;
    const next = rowsOf(section.items, count);
    return next ? { guideSubscriptionsSectionRenderer: { ...section, items: next } } : subs;
  }

  // The list of a block of channels with `count` of them showing; null if there is nothing
  // to change or the list is not built as described above.
  function rowsOf(items, count) {
    const first = items.findIndex((x) => x.guideEntryRenderer);
    const last = items.length - 1;
    const fold = items[last] && items[last].guideCollapsibleEntryRenderer;
    if (first === -1 || !fold || !Array.isArray(fold.expandableItems)) return null;
    const showing = items.slice(first, last);
    if (!showing.every((x) => x.guideEntryRenderer)) return null;
    const all = [...showing, ...fold.expandableItems];
    const n = Math.min(Math.max(count, 0), all.length);
    if (n === showing.length) return null;
    const next = [...items.slice(0, first), ...all.slice(0, n)];
    if (n < all.length) next.push({ guideCollapsibleEntryRenderer: { ...fold, expandableItems: all.slice(n) } });
    return next;
  }

  // The rearranged copy of YouTube's data for the panel, or null if the data is not as expected.
  function arrange(data) {
    const found = parts(data);
    const buttons = topButtons(found);
    if (!buttons) return null;
    if (found.fox) {
      // One block, as YouTube builds it: the buttons, then the group of channels (open,
      // whatever state YouTube sent it in: a folded group would look like a lone button).
      const list = [...buttons];
      if (!hidden.has(CHANNELS)) {
        const group = groupToChannels(found.subsGroup) || found.subsGroup;
        const shown = fill && rows !== null ? rowsOf(group.sectionItems, rows) : null;
        list.push({ guideCollapsibleSectionEntryRenderer: { ...group, sectionItems: shown || group.sectionItems, isCollapsed: false } });
      }
      return { ...data, items: list.length ? [{ guideSectionRenderer: { ...found.main.guideSectionRenderer, items: list } }] : [] };
    }
    const items = [];
    if (buttons.length) items.push({ guideSectionRenderer: { ...found.main.guideSectionRenderer, items: buttons } });
    if (!hidden.has(CHANNELS)) {
      const subs = withTitleToChannels(found.subs);
      items.push(fill && rows !== null ? withChannelRows(subs, rows) : subs);
    }
    return { ...data, items };
  }

  // The same for the collapsed strip: the top block only, no channels. The strip draws the
  // buttons that are marked "primary" (YouTube marks Home, Shorts, Subscriptions and You),
  // so in this copy every button of the block carries that mark.
  function arrangeMini(data) {
    const found = parts(data);
    const buttons = topButtons(found);
    if (!buttons) return null;
    const items = buttons.map((item) => (item.guideEntryRenderer ? { guideEntryRenderer: { ...item.guideEntryRenderer, isPrimary: true } } : item));
    return { ...data, items: [{ guideSectionRenderer: { ...found.main.guideSectionRenderer, items } }] };
  }

  // The logo's data with the Subscriptions page as its address, or null if the data is not
  // as expected. The words shown when the pointer rests on the logo ("YouTube Home") become
  // YouTube's own word for Subscriptions where that is known already, and are left out where
  // it is not.
  function logoToSubscriptions(data) {
    const nav = data && data.endpoint;
    if (!nav || !nav.browseEndpoint || nav.browseEndpoint.browseId !== 'FEwhat_to_watch') return null;
    const meta = nav.commandMetadata || {};
    const endpoint = {
      ...nav,
      commandMetadata: { ...meta, webCommandMetadata: { ...meta.webCommandMetadata, url: '/feed/subscriptions', rootVe: 96368 } },
      browseEndpoint: { browseId: 'FEsubscriptions' },
    };
    return { ...data, endpoint, tooltipText: subsTitle ? { simpleText: subsTitle } : undefined };
  }

  // The panel's data carries YouTube's word for "Subscriptions" in the user's language.
  function noteSubscriptionsTitle(data) {
    try {
      const found = parts(data);
      const head = found && subscriptionsTitle(found);
      const title = head && head.formattedTitle;
      const text = title && (title.simpleText || (Array.isArray(title.runs) ? title.runs.map((r) => r.text).join('') : ''));
      if (!text || text === subsTitle) return;
      subsTitle = text;
      if (logoToSubs) setTimeout(reconcileAll, 0); // the logos get the word too
    } catch {
      // the logo keeps what it has
    }
  }

  // ---- how many channels fit ----
  //
  // YouTube shows 7 subscribed channels and keeps the rest behind "Show more". With "Fill
  // free space" on, the tidy panel shows as many as fit between the buttons and the bottom
  // of the window, and no more: then the panel has nothing to scroll. The number (`rows`) is
  // worked out from the panel as it is drawn (measure), again whenever the window or the
  // panel changes size (watch). For the very first drawing it is guessed, so that the list
  // does not visibly grow right after the page has loaded.

  // YouTube's sizes in 2026-12, for the guess only: the bar above the panel; a row; what a
  // block of buttons takes besides its rows; what the channels' block takes besides its
  // channels (its title row, its "Show more" row, the space around them).
  const BAR = 56;
  const ROW = 40;
  const BLOCK = 25;
  const LIST = 104;
  // The newer build: what its one block takes besides its rows; what the group of channels
  // takes besides its channels (its title row and its "Show more" row).
  const FOX_BLOCK = 24;
  const FOX_LIST = 82;

  function guess(data) {
    const found = parts(data);
    const buttons = topButtons(found);
    if (!buttons) return null;
    const taken = found.fox
      ? BAR + FOX_BLOCK + buttons.length * ROW + FOX_LIST
      : BAR + (buttons.length ? buttons.length * ROW + BLOCK : 0) + LIST;
    return Math.max(0, Math.floor((window.innerHeight - taken) / ROW) - extra);
  }

  const tall = (el) => el.getBoundingClientRect().height;

  // Is the panel on the page the one its data describes: as many blocks, and in each as
  // many rows? YouTube draws a changed panel in a few steps (the "Show more" row can come
  // a moment after the channels), and a measurement taken in between would be off.
  function drawn(guide) {
    const panel = panels.get(guide);
    const data = panel && panel.read();
    if (!data || !Array.isArray(data.items)) return false;
    const blocks = Array.from(guide.querySelectorAll('#sections > *')).filter((block) => tall(block) > 0);
    if (blocks.length !== data.items.length) return false;
    return blocks.every((block, i) => {
      const item = data.items[i];
      const section = item && item[kindOf(item)];
      const items = block.querySelector(':scope > #items');
      if (!section || !Array.isArray(section.items) || !items) return false;
      const rowsDrawn = Array.from(items.children).filter((el) => tall(el) > 0);
      if (rowsDrawn.length !== section.items.length) return false;
      // (newer build) the channels are inside a group of this block: as many rows there, too
      return rowsDrawn.every((el, n) => {
        const group = section.items[n].guideCollapsibleSectionEntryRenderer;
        if (!group) return true;
        const inside = el.querySelector('#section-items');
        return !!inside && Array.from(inside.children).filter((row) => tall(row) > 0).length === group.sectionItems.length;
      });
    });
  }

  // How many channels fit the tidy panel as it is drawn now, the height they have to fit
  // in, and whether the drawing is complete: { rows, room, drawn }. null if that cannot be
  // told: the panel is not drawn, is not the tidy one, or the user has opened the whole list.
  // Only heights are trusted here, never counts of elements: while YouTube redraws the
  // panel, blocks and rows of the drawing before stay in the page for a moment, hidden.
  function measure() {
    const guide = document.querySelector(`${GUIDE}[ytc-guide]`);
    const view = guide && guide.parentElement; // the part of the window the panel scrolls in
    if (!view) return null;
    // The block of channels is the one that starts with the "Subscriptions" title.
    // In the newer build the channels are inside the group under that title; the tidy
    // panel has no other group. A group the user has folded is left alone.
    let list = null;
    let fox = false;
    for (const block of guide.querySelectorAll('#sections > *')) {
      const items = block.querySelector(':scope > #items');
      const title = items && items.querySelector(':scope > ytd-guide-collapsible-section-entry-renderer');
      if (!title || !(tall(title) > 0)) continue;
      const inside = title.querySelector('#section-items');
      if (inside && inside.children.length) {
        if (!(tall(inside) > 0)) return null;
        list = inside;
        fox = true;
      } else {
        list = items;
      }
    }
    if (!list) return null;
    const fold = list.querySelector(':scope > ytd-guide-collapsible-entry-renderer');
    const opened = fold && fold.querySelector('#expanded');
    if (opened && tall(opened) > 0) return null;
    let row = 0;
    let channels = 0; // the height the channels take now
    for (const el of list.querySelectorAll(':scope > ytd-guide-entry-renderer')) {
      const height = tall(el);
      if (!height) continue;
      row = height;
      channels += height;
    }
    if (!row) { // no channel shows: any other row of the panel is as tall
      for (const el of guide.querySelectorAll('ytd-guide-entry-renderer')) {
        row = tall(el);
        if (row) break;
      }
    }
    const room = tall(view);
    // What the panel holds. The newer build stretches the panel to the height of its part
    // of the window, so there the heights of what is in it are added up.
    const all = fox ? Array.from(guide.children).reduce((sum, el) => sum + tall(el), 0) : tall(guide);
    if (!row || !room || !all) return null;
    // One pixel is kept free, so that rounding can never leave the panel a hair too tall.
    return { rows: Math.max(0, Math.floor((room - 1 - (all - channels)) / row)), room, drawn: drawn(guide) };
  }

  // Two safeguards, so that the list can never go back and forth without end:
  //  - a panel that is still being drawn is not acted on: it is looked at again shortly.
  //    (A few times only: should YouTube one day draw the panel in a way that drawn() does
  //    not recognise, the heights are still the best there is to go by.)
  //  - the list may only grow a few times for one height of the panel's part of the window.
  //    After that it only gets shorter, until that height, the settings or YouTube's data
  //    change.
  const LOOKS = 5;
  const TURNS = 3;
  let looks = 0;
  let calm = { room: 0, turns: 0 };
  const calmAgain = () => { calm = { room: 0, turns: 0 }; };

  function fit() {
    if (!tidy || !fill || hidden.has(CHANNELS)) return;
    const now = measure();
    if (!now) return;
    if (!now.drawn && looks < LOOKS) {
      looks++;
      fitSoon();
      return;
    }
    looks = 0;
    if (now.room !== calm.room) calm = { room: now.room, turns: 0 };
    if (now.rows === rows) return;
    if (rows !== null && now.rows > rows && calm.turns >= TURNS) return;
    calm.turns++;
    rows = now.rows;
    reconcileAll();
  }

  // Every call puts the look off a little: while the window is being dragged to a new
  // size, or YouTube is drawing, nothing is done until that has stopped.
  const PAUSE = 80;
  let fitting = 0;
  function fitSoon() {
    clearTimeout(fitting);
    fitting = setTimeout(() => {
      fitting = 0;
      try {
        fit();
      } catch {
        // the list keeps the length it has
      }
    }, PAUSE);
  }

  // Told whenever the panel, or the part of the window it sits in, changes size.
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(fitSoon) : null;
  const watched = new WeakSet();
  function watch(el) {
    if (!sizes || el.localName !== GUIDE || watched.has(el) || !el.parentElement) return;
    watched.add(el);
    sizes.observe(el);
    sizes.observe(el.parentElement);
  }

  // Each time YouTube hands the panel its data: the first time, make the guess.
  function seenByPanel(data) {
    noteSubscriptionsTitle(data);
    calmAgain();
    if (rows === null) rows = guess(data);
  }

  const stripKey = () => [...hidden].sort().join(',');
  const panelKey = () => `${stripKey()}/${fill ? rows : 'own'}`;
  const panelOff = () => (signedIn() ? 'changed' : 'signed-out');

  // The changes that can be made to a component's data. Each one:
  //   wanted()   do the settings ask for it?
  //   key()      differs whenever the settings would lead to a different result
  //   apply()    the changed copy of the data; the data itself if there is nothing to change;
  //              null if the data is not as expected
  //   mark, off  flags on the element: "this change shows" / "wanted, but not possible" (with why)
  //   why()      the reason to put in the second flag
  const tidyWith = (apply, key) => ({ wanted: () => tidy, key, apply, mark: 'ytc-guide', off: 'ytc-guide-off', why: panelOff });
  const LOGO_LINK = { wanted: () => logoToSubs, key: () => subsTitle, apply: logoToSubscriptions, mark: 'ytc-logo', off: 'ytc-logo-off', why: () => 'changed' };

  // One entry for each kind of component whose data is swapped: its changes, made in this
  // order, each on the result of the one before; and optionally seen(), which is called
  // with every original YouTube hands over.
  const KINDS = {
    [GUIDE]: { changes: [tidyWith(arrange, panelKey)], seen: seenByPanel },
    [MINI]: { changes: [tidyWith(arrangeMini, stripKey)], seen: noteSubscriptionsTitle },
    [LOGO]: { changes: [LOGO_LINK] },
  };
  const ALL = Object.keys(KINDS).join(',');

  // ---- giving YouTube the changed data ----
  //
  // A component keeps what it shows in its "data" property. YouTube fills that in through
  // the component's setProperties() (the panel and the strip), by plain assignment, or
  // straight through the component's _setPendingProperty() (the logo, which gets its data
  // from the top bar it sits in). All three ways are intercepted on each component: what
  // YouTube stores is remembered as the original, and what actually goes in is the changed
  // copy.

  const panels = new WeakMap(); // element -> its record (see adopt)
  const copies = new WeakSet(); // changed copies made here

  // The getter and setter behind a property of a component. The panel's component inherits
  // them, the strip's component has them itself; either way they must be replaceable.
  function accessorOf(obj, name) {
    for (let p = obj; p; p = Object.getPrototypeOf(p)) {
      const d = Object.getOwnPropertyDescriptor(p, name);
      if (d) return d.get && d.set && (p !== obj || d.configurable) ? d : null;
    }
    return null;
  }

  function signedIn() {
    try {
      return !!(window.ytcfg && window.ytcfg.get && window.ytcfg.get('LOGGED_IN'));
    } catch {
      return false;
    }
  }

  // What the component should hold for its original data and the current settings.
  // Also flags the element. The answer is kept, so asking twice gives the same object.
  function plan(panel) {
    const { original, kind } = panel;
    const key = kind.changes.map((change) => (change.wanted() ? 'on:' + change.key() : 'off')).join('|');
    if (panel.shown && panel.shown.original === original && panel.shown.key === key) return panel.shown.data;

    let data = original;
    for (const change of kind.changes) {
      let made = false;
      let off = null;
      if (original && change.wanted()) {
        let next = null;
        try {
          next = change.apply(data);
        } catch {
          next = null;
        }
        if (!next) off = change.why();
        else if (next !== data) {
          data = next;
          made = true;
        }
      }
      panel.el.toggleAttribute(change.mark, made);
      if (off) panel.el.setAttribute(change.off, off);
      else panel.el.removeAttribute(change.off);
    }
    if (data !== original) copies.add(data);
    panel.shown = { original, key, data };
    return data;
  }

  // YouTube is storing `value` as the component's data: what should go in instead.
  function incoming(panel, value) {
    if (value && copies.has(value)) return value; // one of our own copies, handed back
    panel.original = value || undefined;
    if (!value) {
      panel.shown = null;
      for (const change of panel.kind.changes) {
        panel.el.removeAttribute(change.mark);
        panel.el.removeAttribute(change.off);
      }
      return value;
    }
    if (panel.kind.seen) panel.kind.seen(value);
    watch(panel.el);
    return plan(panel);
  }

  function adopt(el) {
    if (panels.has(el)) return panels.get(el);
    const ctrl = el && el.polymerController;
    const kind = el && KINDS[el.localName];
    if (!ctrl || !kind) return null;
    const inherited = accessorOf(ctrl, 'data');
    const setProperties = ctrl.setProperties;
    if (!inherited || typeof setProperties !== 'function') return null;

    const panel = {
      el,
      kind,
      original: inherited.get.call(ctrl) || undefined, // the data YouTube last gave it
      shown: null, // { original, key, data }: what plan() last answered
      read: () => inherited.get.call(ctrl),
      write: (data) => setProperties.call(ctrl, { data }),
    };
    panels.set(el, panel);
    if (panel.original && kind.seen) kind.seen(panel.original);

    const setPending = ctrl._setPendingProperty;
    if (typeof setPending === 'function') {
      ctrl._setPendingProperty = function (name, value, ...rest) {
        let next = value;
        try {
          if (name === 'data') next = incoming(panel, value);
        } catch {
          next = value;
        }
        return setPending.call(this, name, next, ...rest);
      };
    }

    ctrl.setProperties = function (props, ...rest) {
      let next = props;
      try {
        if (props && typeof props === 'object' && 'data' in props) next = { ...props, data: incoming(panel, props.data) };
      } catch {
        next = props;
      }
      return setProperties.call(this, next, ...rest);
    };
    Object.defineProperty(ctrl, 'data', {
      configurable: true,
      enumerable: true,
      get() { return inherited.get.call(this); },
      set(value) {
        let next = value;
        try {
          next = incoming(panel, value);
        } catch {
          next = value;
        }
        inherited.set.call(this, next);
      },
    });
    return panel;
  }

  // Bring one component in line with the settings, if it is not already.
  function reconcile(el) {
    const panel = adopt(el);
    if (!panel) return;
    watch(el);
    // Should data ever have come in by a way that is not watched: take what is there now.
    const held = panel.read();
    if (held && held !== panel.original && !copies.has(held)) {
      panel.original = held;
      if (panel.kind.seen) panel.kind.seen(held);
    }
    if (!panel.original) return;
    if (!panel.shown && !panel.kind.changes.some((change) => change.wanted())) return; // untouched so far, and nothing is wanted
    const before = panel.shown && panel.shown.data;
    const data = plan(panel);
    if (data !== before) panel.write(data);
  }

  function reconcileAll() {
    for (const el of Array.from(document.querySelectorAll(ALL))) {
      try {
        reconcile(el);
      } catch {
        // leave this one as YouTube has it
      }
    }
  }

  // Get in before YouTube gives a new component its data: YouTube builds each component in
  // its element's createElement(); the component exists right after that, still empty.
  function hookClass(tag) {
    const cls = customElements.get(tag);
    const proto = cls && cls.prototype;
    if (!proto || !Object.prototype.hasOwnProperty.call(proto, 'createElement') || typeof proto.createElement !== 'function') return;
    const create = proto.createElement;
    proto.createElement = function (...args) {
      try {
        return create.apply(this, args);
      } finally {
        try {
          adopt(this);
        } catch {
          // leave this one as YouTube has it
        }
      }
    };
  }

  // New settings. A button that comes or goes makes room for one channel less or more:
  // that much is known at once (from the guess before and after), so the list changes in
  // the same step as the buttons. What is drawn is measured afterwards all the same.
  function guessNow() {
    try {
      const guide = document.querySelector(GUIDE);
      const panel = guide && panels.get(guide);
      return panel && panel.original ? guess(panel.original) : null;
    } catch {
      return null;
    }
  }

  function settingsChanged() {
    const before = guessNow();
    readSettings();
    const after = guessNow();
    if (rows !== null && before !== null && after !== null) rows = Math.max(0, rows + after - before);
    calmAgain();
    reconcileAll();
    fitSoon();
  }

  readSettings();
  document.addEventListener('ytc-settings', settingsChanged);
  document.addEventListener('ytc-panel-rows', settingsChanged); // groups came or went
  window.addEventListener('resize', fitSoon);
  for (const tag of Object.keys(KINDS)) {
    customElements.whenDefined(tag).then(() => {
      hookClass(tag);
      reconcileAll();
    });
  }
})();
