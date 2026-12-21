(() => {
  // sizes and tag names only: no names, titles or addresses
  const cards = [...document.querySelectorAll('ytm-video-with-context-renderer, ytm-compact-video-renderer, yt-lockup-view-model, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2')].filter((c) => c.getClientRects().length);
  const kinds = {};
  for (const c of cards.slice(0, 40)) {
    const pic = c.querySelector('ytm-thumbnail-cover, ytm-compact-thumbnail, yt-thumbnail-view-model, .shortsLockupViewModelHostThumbnailContainer');
    const r = c.getBoundingClientRect(); const p = pic ? pic.getBoundingClientRect() : null;
    const key = `${c.localName} card ${Math.round(r.width)} wide, picture ${p ? Math.round(p.width) + 'x' + Math.round(p.height) + ' (' + (p.width / p.height).toFixed(2) + ')' : 'none'}`;
    kinds[key] = (kinds[key] || 0) + 1;
  }
  const tops = {}; for (const c of cards) { const t = Math.round(c.getBoundingClientRect().top); tops[t] = (tops[t] || 0) + 1; }
  const perRow = {}; for (const n of Object.values(tops)) perRow[n] = (perRow[n] || 0) + 1;
  return { path: location.pathname, width: innerWidth, showing: cards.length, kinds, rowsByCount: perRow, sideScroll: document.documentElement.scrollWidth > innerWidth + 1 };
})()
