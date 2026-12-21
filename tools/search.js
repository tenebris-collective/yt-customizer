// One-line report of a page of search results for the test browser: what kinds of blocks it
// holds and which of them carry the red bracket ("not a search result"). Kinds only.
(() => {
  const search = document.querySelector('ytd-search');
  if (!search || !location.pathname.startsWith('/results')) return 'not a search page';
  const items = [...search.querySelectorAll('ytd-item-section-renderer > #contents > *')];
  const marked = (el) => {
    const b = getComputedStyle(el, '::before');
    return b.content !== 'none' && b.position === 'absolute' && parseFloat(b.borderLeftWidth) > 0;
  };
  const kinds = {};
  for (const el of items) {
    const name = el.localName.replace(/^ytd-|-renderer$/g, '');
    const k = (kinds[name] = kinds[name] || { n: 0, marked: 0, showing: 0 });
    k.n++;
    if (marked(el)) k.marked++;
    if (el.getClientRects().length) k.showing++;
  }
  const first = items.find((el) => marked(el) && el.getClientRects().length);
  let where = 'no marked block is showing';
  if (first) {
    const r = first.getBoundingClientRect();
    const b = getComputedStyle(first, '::before');
    const left = r.left + parseFloat(b.left);
    const area = search.getBoundingClientRect();
    where = `first showing mark: on a ${first.localName.replace(/^ytd-|-renderer$/g, '')}, bracket at x=${Math.round(left)}..${Math.round(left + parseFloat(b.width))} (search area starts at ${Math.round(area.left)}), block ${Math.round(r.width)}x${Math.round(r.height)}, colour ${b.borderLeftColor}`;
  }
  return `${decodeURIComponent(location.search)} | ${Object.entries(kinds).map(([k, v]) => `${k}: ${v.n} (marked ${v.marked}, showing ${v.showing})`).join(' | ')} | ${where} | sideways scroll: ${document.documentElement.scrollWidth > innerWidth}`;
})()
