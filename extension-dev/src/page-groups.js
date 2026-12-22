// Page script (runs inside YouTube's own JavaScript world).
//
// Subscription groups (see cleanGroups in settings.js): on the "All subscriptions" page
// this writes on each channel's card which channel it is, as ytc-channel="UC...".
// groups-edit.js, on the extension's side, cannot see YouTube's data and reads that.
// It only reads what YouTube gave the card, and only while the groups are switched on and
// that page is showing. A card whose data is not as expected gets no mark.
//
// Depends on: ytd-channel-renderer with data.channelId (2026-12).
(() => {
  'use strict';

  if (window.__ytcGroupsScript) return;
  window.__ytcGroupsScript = true;

  const root = document.documentElement;
  const PAGE = 'ytd-browse[page-subtype="subscriptions-channels"]';
  const CARD = 'ytd-channel-renderer';
  const MARK = 'ytc-channel';

  let on = false;
  function readSettings() {
    try {
      const s = JSON.parse(root.getAttribute('data-ytc-settings'));
      on = !!(s && s.groups && s.groups.on === true);
    } catch {
      on = false;
    }
  }

  function idOf(card) {
    try {
      const raw = card.rawProps && typeof card.rawProps.data === 'function' ? card.rawProps.data() : null;
      const data = raw || (card.polymerController || card).data;
      const id = data && data.channelId;
      return typeof id === 'string' && /^UC[\w-]{10,38}$/.test(id) ? id : '';
    } catch {
      return '';
    }
  }

  function look(card) {
    const id = idOf(card);
    if ((card.getAttribute(MARK) || '') === id) return;
    if (id) card.setAttribute(MARK, id);
    else card.removeAttribute(MARK);
  }

  // YouTube loads the channels in batches and can give a card another channel. That always
  // changes something inside the card (its name, its links, its picture), so the cards in
  // which something changed are looked at at once, and all of them a moment later.
  let watched = null; // the page element being watched
  let soon = 0;
  const lookAll = () => { if (watched) for (const card of watched.querySelectorAll(CARD)) look(card); };
  function lookSoon() {
    if (soon) return;
    soon = setTimeout(() => {
      soon = 0;
      lookAll();
    }, 200);
  }

  const observer = new MutationObserver((records) => {
    const cards = new Set();
    for (const { target, addedNodes } of records) {
      const el = target.nodeType === 1 ? target : target.parentElement;
      const card = el && el.closest(CARD);
      if (card) {
        cards.add(card);
        continue;
      }
      for (const node of addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.localName === CARD) cards.add(node);
        else for (const inner of node.querySelectorAll(CARD)) cards.add(inner);
      }
    }
    if (!cards.size) return;
    cards.forEach(look);
    lookSoon();
  });

  // Which page is showing? Watch it, or stop watching.
  let timer = 0;
  function sync(tries = 20) {
    clearTimeout(timer);
    const here = on && /^\/feed\/channels\/?$/.test(location.pathname);
    const page = here ? document.querySelector(`${PAGE}:not([hidden])`) : null;
    if (page !== watched) {
      observer.disconnect();
      watched = page;
      if (page) observer.observe(page, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'src'] });
    }
    if (page) lookAll();
    else if (here && tries > 0) timer = setTimeout(sync, 500, tries - 1); // (the page comes a moment after its address)
    if (!on) for (const card of document.querySelectorAll(`${CARD}[${MARK}]`)) card.removeAttribute(MARK);
  }

  document.addEventListener('ytc-settings', () => { readSettings(); sync(); });
  document.addEventListener('yt-navigate-finish', () => sync());
  document.addEventListener('yt-page-data-updated', () => sync());
  readSettings();
  sync();
})();
