// Short form of measure.js: one line.  node tools/tb.mjs evalfile tools/brief.js
(() => {
  const g = [...document.querySelectorAll('ytd-rich-grid-renderer')].find((x) => x.offsetParent !== null);
  if (!g) return 'no visible grid at ' + location.pathname;
  const kids = [...g.querySelectorAll(':scope > #contents > *')];
  const seq = [];
  const lefts = new Set();
  let lastTop = null;
  for (const el of kids) {
    if (el.localName !== 'ytd-rich-item-renderer') { seq.push('[' + el.localName.replace('ytd-', '').replace('-renderer', '') + ']'); lastTop = null; continue; }
    if (el.hidden || getComputedStyle(el).display === 'none') continue;
    const r = el.getBoundingClientRect();
    const top = Math.round(r.top + scrollY);
    if (top !== lastTop) { seq.push(0); lefts.add(Math.round(r.left)); lastTop = top; }
    seq[seq.length - 1]++;
  }
  const first = kids.find((k) => k.localName === 'ytd-rich-item-renderer');
  return `${location.pathname} | subtype=${g.closest('ytd-browse')?.getAttribute('page-subtype')} | youtube=${g.polymerController?.elementsPerRow} var=${getComputedStyle(g).getPropertyValue('--ytd-rich-grid-items-per-row').trim()} mark=${g.getAttribute('ytc-per-row')}${g.hasAttribute('ytc-fallback') ? ' FALLBACK' : ''} page-script=${document.documentElement.hasAttribute('ytc-page')} | rows: ${seq.join(' ')} | lefts=${[...lefts].join(',')} | itemWidth=${first ? Math.round(first.getBoundingClientRect().width) : '-'}`;
})()
