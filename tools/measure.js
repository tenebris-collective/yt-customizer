// Run with:  node tools/tb.mjs evalfile tools/measure.js
// Reports how the visible video grid is laid out: videos in each row, alignment, and
// whether the extension's page script is in control of it.
(() => {
  const grids = [...document.querySelectorAll('ytd-rich-grid-renderer')].filter((g) => g.offsetParent !== null);
  if (!grids.length) return JSON.stringify({ error: 'no visible grid', url: location.href });
  const g = grids[0];
  const ctrl = g.polymerController;
  const kids = [...g.querySelectorAll(':scope > #contents > *')];
  const rows = [];
  let lastTop = null;
  const order = [];
  for (const el of kids) {
    const tag = el.localName;
    if (tag !== 'ytd-rich-item-renderer') { order.push(tag.replace('ytd-', '').replace('-renderer', '')); lastTop = null; continue; }
    if (el.hidden || getComputedStyle(el).display === 'none') continue;
    const r = el.getBoundingClientRect();
    const top = Math.round(r.top + scrollY);
    if (top !== lastTop) { rows.push({ n: 0, left: Math.round(r.left), width: Math.round(r.width) }); order.push(rows.length - 1); lastTop = top; }
    const row = rows[rows.length - 1];
    row.n++;
    row.right = Math.round(r.right);
  }
  const items = kids.filter((k) => k.localName === 'ytd-rich-item-renderer');
  const c = g.querySelector('#contents').getBoundingClientRect();
  return JSON.stringify({
    url: location.pathname,
    subtype: g.closest('ytd-browse')?.getAttribute('page-subtype') ?? null,
    viewport: innerWidth,
    youtubeSays: ctrl && ctrl.elementsPerRow,
    styleVar: getComputedStyle(g).getPropertyValue('--ytd-rich-grid-items-per-row').trim(),
    controlledByExtension: g.getAttribute('ytc-per-row'),
    items: items.length,
    hiddenItems: items.filter((i) => i.hidden || getComputedStyle(i).display === 'none').length,
    rowSizes: rows.map((r) => r.n).join(','),
    lefts: [...new Set(rows.map((r) => r.left))].join(','),
    itemWidth: [...new Set(rows.map((r) => r.width))].join(','),
    contents: Math.round(c.left) + '..' + Math.round(c.right),
    sequence: order.map((o) => (typeof o === 'number' ? rows[o].n : '[' + o + ']')).join(' '),
    debug: window.__ytcDebug || null,
  }, null, 1);
})()
