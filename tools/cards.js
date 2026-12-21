// One-screen report on the video cards of the page showing: how many carry each mark of
// page-cards.js, how many of those are showing, and whether the rows of the feed are full.
// Counts only: no titles, no channel names.
(() => {
  const vis = (e) => e.getClientRects().length > 0;
  const page = [...document.querySelectorAll('ytd-browse, ytd-search, ytd-watch-flexy')].find((p) => !p.hasAttribute('hidden') && vis(p));
  if (!page) return 'no page showing';
  const out = [`${location.pathname} (${page.localName}${page.getAttribute('page-subtype') ? ' ' + page.getAttribute('page-subtype') : ''})`];
  const MARKS = ['ytc-watched', 'ytc-live', 'ytc-upcoming', 'ytc-members', 'ytc-short', 'ytc-blocked'];
  for (const tag of ['ytd-rich-item-renderer', 'yt-lockup-view-model', 'ytd-video-renderer', 'ytd-channel-renderer', 'ytd-compact-video-renderer']) {
    const cards = [...page.querySelectorAll(tag)];
    if (!cards.length) continue;
    const marks = MARKS.map((m) => { const have = cards.filter((c) => c.hasAttribute(m)); return have.length ? `${m.slice(4)} ${have.length} (showing ${have.filter(vis).length})` : ''; }).filter(Boolean);
    out.push(`${tag}: ${cards.length}, showing ${cards.filter(vis).length} | ${marks.join(', ') || 'no marks'}`);
  }
  const grid = page.querySelector('ytd-rich-grid-renderer:not([is-shorts-grid])>#contents');
  if (grid && vis(grid)) {
    // Rows as they are drawn (a dense grid draws cards in another order than the page lists them).
    const kids = [...grid.children].filter(vis);
    const lines = new Map();
    for (const k of kids) {
      const top = Math.round(k.getBoundingClientRect().top + scrollY);
      const card = k.localName === 'ytd-rich-item-renderer';
      if (!lines.has(top)) lines.set(top, card ? 0 : k.localName === 'ytd-rich-section-renderer' ? 'S' : k.localName === 'ytd-continuation-item-renderer' ? 'more' : '?');
      if (card) lines.set(top, lines.get(top) + 1);
    }
    const sizes = [...lines.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    const nums = sizes.filter((x) => typeof x === 'number');
    const full = Math.max(0, ...nums);
    const lastRow = sizes.map((x) => typeof x === 'number').lastIndexOf(true);
    const short = sizes.map((x, i) => (typeof x === 'number' && x < full && i !== lastRow ? i : -1)).filter((i) => i >= 0);
    out.push(`feed: ${getComputedStyle(grid).display}, ${full} per row, rows ${nums.length}, short rows before the last: ${short.length}${short.length ? ' (at ' + short.slice(0, 5).join(',') + ')' : ''} | drawn: ${sizes.slice(0, 14).join(' ')}${sizes.length > 14 ? ' …' : ''}`);
    const ads = [...grid.querySelectorAll('ytd-ad-slot-renderer')];
    if (ads.length) out.push(`ads in the feed: ${ads.length}, showing ${ads.filter(vis).length}`);
  }
  const title = [...page.querySelectorAll('a.ytLockupMetadataViewModelTitle>span, a#video-title>yt-formatted-string')].filter(vis);
  const caps = title.filter((t) => { const w = t.textContent.match(/[\p{L}]{4,}/gu) || []; return w.some((x) => x === x.toUpperCase() && x !== x.toLowerCase()); });
  const imgs = [...page.querySelectorAll('yt-thumbnail-view-model img, ytd-thumbnail img')].filter((i) => vis(i) && i.src);
  out.push(`titles showing ${title.length}, with a word of 4+ capitals: ${caps.length} | pictures ${imgs.length}: frames ${imgs.filter((i) => /\/(hq720_2|hq2)\.jpg/.test(i.src)).length}, own ${imgs.filter((i) => !/\/(hq720_2|hq2)\.jpg/.test(i.src)).length}`);
  return out.join('\n');
})()
