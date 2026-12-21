// Reports the shelves (titled strips such as Shorts or news) inside the visible grid:
// how many items each shows per row and whether its rows are full.
//   node tools/tb.mjs evalfile tools/shelves.js
(() => {
  const g = [...document.querySelectorAll('ytd-rich-grid-renderer')].find((x) => x.offsetParent !== null);
  if (!g) return 'no visible grid';
  const c = g.querySelector('#contents').getBoundingClientRect();
  const out = [`grid: youtube=${g.polymerController?.elementsPerRow} mark=${g.getAttribute('ytc-per-row')} contents=${Math.round(c.left)}..${Math.round(c.right)}`];
  for (const shelf of g.querySelectorAll('ytd-rich-shelf-renderer')) {
    const items = [...shelf.querySelectorAll('ytd-rich-item-renderer')];
    const visible = items.filter((i) => !i.hidden && getComputedStyle(i).display !== 'none' && i.getBoundingClientRect().width > 0);
    const rows = [];
    let lastTop = null;
    for (const i of visible) {
      const r = i.getBoundingClientRect();
      const top = Math.round(r.top + scrollY);
      if (top !== lastTop) { rows.push({ n: 0, left: Math.round(r.left) }); lastTop = top; }
      rows[rows.length - 1].n++;
      rows[rows.length - 1].right = Math.round(r.right);
    }
    const title = (shelf.querySelector('#title, h2')?.textContent || '').trim().slice(0, 28);
    const kind = shelf.hasAttribute('is-shorts') ? 'shorts' : 'videos';
    out.push(`shelf "${title}" (${kind}): items=${items.length} visible=${visible.length} rows=${rows.map((r) => r.n).join(',')} span=${rows[0] ? rows[0].left + '..' + rows[0].right : '-'} width=${visible[0] ? Math.round(visible[0].getBoundingClientRect().width) : '-'} attrs=${[...shelf.attributes].map((a) => a.name).filter((n) => !/^(class|style)$/.test(n)).join(',')}`);
  }
  return out.join('\n');
})()
