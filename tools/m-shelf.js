(() => {
  const shelves = [...document.querySelectorAll('ytm-search grid-shelf-view-model')];
  const one = (s) => {
    const r = s.getBoundingClientRect();
    const items = [...s.querySelectorAll('.ytGridShelfViewModelGridShelfItem')];
    const tops = {}; for (const i of items) { const t = Math.round(i.getBoundingClientRect().top); tops[t] = (tops[t] || 0) + 1; }
    const first = items[0]; const pic = first && first.querySelector('.shortsLockupViewModelHostThumbnailContainer, yt-thumbnail-view-model, img');
    const pr = pic ? pic.getBoundingClientRect() : null;
    return { box: [Math.round(r.width), Math.round(r.height)], perRow: Object.values(tops).join('+'), item: first ? [Math.round(first.getBoundingClientRect().width), Math.round(first.getBoundingClientRect().height)] : null, pic: pr ? [Math.round(pr.width), Math.round(pr.height)] : null };
  };
  return { width: innerWidth, sideScroll: document.documentElement.scrollWidth > innerWidth + 1, shelves: shelves.slice(0, 3).map(one) };
})()
