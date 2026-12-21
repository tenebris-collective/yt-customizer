// Report on the two Shorts buttons of the side panel and of the collapsed strip, for the
// test browser: YouTube's own "Shorts" (the player) and the extension's "Sub Shorts" (the
// grid page of the subscriptions' Shorts).
// With window.__clickShorts = 'panel' | 'strip' it also clicks the "Sub Shorts" button
// there. It never clicks YouTube's own Shorts button, which would play a Short.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const GRID_URL = '/feed/subscriptions/shorts';
  const dataOf = (el) => (el.polymerController || el).data || {};
  const isPlayer = (el) => { const d = dataOf(el); return !!(d.serviceEndpoint && d.serviceEndpoint.reelWatchEndpoint); };
  const isGrid = (el) => { const nav = dataOf(el).navigationEndpoint || {}; return !!(nav.browseEndpoint && nav.browseEndpoint.browseId === 'FEsubscriptions_shorts'); };
  const find = (panelTag, entryTag) => {
    const panel = document.querySelector(panelTag);
    const entries = panel ? [...panel.querySelectorAll(entryTag)] : [];
    return { panel, entries, player: entries.find(isPlayer), grid: entries.find(isGrid) };
  };
  const read = () => ({ panel: find('ytd-guide-renderer', 'ytd-guide-entry-renderer'), strip: find('ytd-mini-guide-renderer', 'ytd-mini-guide-entry-renderer') });
  let spots = read();
  const one = (el, entries) => {
    if (!el) return 'none';
    const a = el.querySelector('a');
    const title = el.querySelector('.title');
    const lit = el.hasAttribute('active') || el.hasAttribute('is-active') || el.classList.contains('is-active');
    const cut = title ? title.scrollWidth > title.clientWidth + 1 : false;
    const icon = !!el.querySelector('yt-icon svg, .guide-icon svg, svg');
    return `"${title ? title.textContent.trim() : '?'}" at place ${entries.indexOf(el) + 1} href=${a ? a.getAttribute('href') : '-'} showing=${el.getClientRects().length > 0} lit=${lit} icon=${icon}${cut ? ' TITLE CUT OFF' : ''}`;
  };
  const describe = (name) => {
    const { panel, entries, player, grid } = spots[name];
    if (!panel) return `${name}: not there`;
    return `${name} (tidy=${panel.hasAttribute('ytc-guide')}): Shorts = ${one(player, entries)} | Sub Shorts = ${one(grid, entries)}`;
  };
  const out = [];
  const which = window.__clickShorts;
  window.__clickShorts = undefined;
  if (which) {
    const el = (spots[which] || {}).grid;
    const a = el && el.querySelector('a');
    if (!a || a.getAttribute('href') !== GRID_URL) return `NOT clicked: the ${which} has no "Sub Shorts" button that leads to the grid (href=${a ? a.getAttribute('href') : 'none'})`;
    const stamp = (window.__stay = window.__stay || Math.random());
    const from = location.pathname;
    a.click();
    await sleep(5000);
    const browse = [...document.querySelectorAll('ytd-browse')].find((b) => !b.hasAttribute('hidden'));
    const grid = browse && browse.querySelector('ytd-rich-grid-renderer');
    const cards = grid ? [...grid.querySelectorAll(':scope > #contents > ytd-rich-item-renderer')] : [];
    const tops = new Set(cards.filter((c) => c.getClientRects().length).map((c) => Math.round(c.getBoundingClientRect().top)));
    const firstRow = cards.filter((c) => c.getClientRects().length && Math.round(c.getBoundingClientRect().top) === Math.min(...tops)).length;
    out.push(`clicked the ${which}'s "Sub Shorts" on ${from} -> ${location.pathname} | same page load: ${window.__stay === stamp} | page kind: ${browse ? browse.getAttribute('page-subtype') : '-'} | Shorts grid: ${!!(grid && grid.hasAttribute('is-shorts-grid'))} with ${cards.length} cards, ${firstRow} per row | a video playing: ${[...document.querySelectorAll('video')].some((v) => !v.paused && v.getClientRects().length)} | Shorts player open: ${location.pathname.startsWith('/shorts')} | tab title: ${document.title.replace(/^\(\d+\)\s*/, '')}`);
    spots = read();
  }
  out.push(`${location.pathname} | ${describe('panel')}`);
  out.push(`${location.pathname} | ${describe('strip')}`);
  const lit = [...document.querySelectorAll('ytd-guide-entry-renderer[active], ytd-mini-guide-entry-renderer[is-active], ytd-mini-guide-entry-renderer.is-active')].length;
  out.push(`buttons lit in all: ${lit}`);
  return out.join('\n');
})()
