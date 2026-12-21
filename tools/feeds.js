// One-line report of the feed that is showing (Home or Subscriptions) for the test browser:
// its full-width blocks ("sections"), which of them show, and how the rows of videos come out.
(() => {
  const browse = [...document.querySelectorAll('ytd-browse')].find((b) => !b.hasAttribute('hidden'));
  const grid = browse && browse.querySelector('ytd-rich-grid-renderer');
  if (!grid) return 'no feed showing';
  let hide = '?';
  try { hide = JSON.parse(document.documentElement.getAttribute('data-ytc-settings')).hide.join(',') || '-'; } catch { /* keep ? */ }
  const shown = (el) => getComputedStyle(el).display !== 'none';
  const kids = [...grid.querySelector('#contents').children];
  const sections = kids.filter((k) => k.localName === 'ytd-rich-section-renderer').map((k) => {
    const inner = k.querySelector(':scope > #content > *');
    let kind = inner ? inner.localName.replace(/^ytd-|-renderer$/g, '') : 'empty';
    if (inner && inner.localName === 'ytd-rich-shelf-renderer') kind = inner.hasAttribute('is-shorts') ? 'Shorts shelf' : 'video shelf';
    if (inner && inner.localName === 'ytd-shelf-renderer') kind = 'header';
    return `${kind}:${shown(k) ? 'shown' : 'hidden'}`;
  });
  const rows = [];
  let top = null;
  for (const k of kids.filter(shown)) {
    const r = k.getBoundingClientRect();
    if (!r.height) continue;
    const isItem = k.localName === 'ytd-rich-item-renderer';
    const t = Math.round(r.top + scrollY);
    if (top === null || Math.abs(t - top) > 6 || !isItem) { rows.push({ item: isItem, n: 0, left: Math.round(r.left) }); top = t; }
    rows[rows.length - 1].n++;
  }
  const counts = rows.filter((r) => r.item).map((r) => r.n);
  const most = Math.max(0, ...counts);
  const short = counts.slice(0, -1).filter((n) => n !== most).length;
  const lefts = [...new Set(rows.filter((r) => r.item).map((r) => r.left))];
  const order = rows.map((r) => (r.item ? r.n : '|')).join(' ').replace(/(\d+)(?: \1){3,}/g, (m, n) => `${n}×${m.split(' ').length}`);
  const links = [...grid.querySelectorAll('a[href^="/shorts/"]')].filter((a) => a.getClientRects().length).length;
  return `${location.pathname} (${browse.getAttribute('page-subtype')}) | switched off: ${hide} | sections: ${sections.join(', ') || 'none'} | rows of videos: ${counts.length}, ${most} per row, rows not full (last one aside): ${short}, row starts at x=${lefts.join('/')} | order: ${order} | Shorts links showing: ${links} | page per row=${grid.polymerController ? grid.polymerController.elementsPerRow : '?'}`;
})()
