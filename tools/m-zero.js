(() => {
  // which kinds of blocks a search page holds, and whether any came out empty or 0 wide
  const list = document.querySelector('ytm-search ytm-section-list-renderer>lazy-list');
  if (!list) return { list: false };
  const kinds = {}; const zero = [];
  const blocks = [...list.querySelectorAll(':scope>ytm-item-section-renderer>lazy-list>*, :scope>:not(ytm-item-section-renderer)')];
  for (const b of blocks) {
    const r = b.getBoundingClientRect();
    const k = b.localName; kinds[k] = (kinds[k] || 0) + 1;
    if (b.getClientRects().length && (r.width < 2 || r.height < 2) && b.children.length) zero.push(`${k} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  const inlineZero = [...document.querySelectorAll('ytm-search [style*="width: 0px"]')].map((e) => e.localName + '.' + String(e.className).split(/\s+/)[0]);
  const cols = getComputedStyle(list).gridTemplateColumns.split(' ').length;
  return { q: new URLSearchParams(location.search).get('search_query'), cols, kinds, zeroBoxes: zero.slice(0, 6), inlineZeroWidth: [...new Set(inlineZero)], sideScroll: document.documentElement.scrollWidth > innerWidth + 1 };
})()
