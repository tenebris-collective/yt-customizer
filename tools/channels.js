// One-screen report of the "All subscriptions" page (/feed/channels) for the test browser.
// Prints sizes and counts only: no channel names.
(() => {
  const browse = [...document.querySelectorAll('ytd-browse[page-subtype="subscriptions-channels"]')].find((b) => !b.hasAttribute('hidden'));
  if (!browse) return 'not the All subscriptions page: ' + location.pathname;
  const items = [...browse.querySelectorAll('ytd-channel-renderer')];
  if (!items.length) return 'no channels listed';
  const shown = (el) => {
    if (!el) return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) if (getComputedStyle(e).display === 'none') return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const rows = [];
  let top = null;
  for (const it of items) {
    const t = Math.round(it.getBoundingClientRect().top + scrollY);
    if (top === null || Math.abs(t - top) > 4) { rows.push(0); top = t; }
    rows[rows.length - 1]++;
  }
  const first = items[0];
  const r = first.getBoundingClientRect();
  const lefts = items.map((it) => it.getBoundingClientRect().left);
  const rights = items.map((it) => it.getBoundingClientRect().right);
  const grid = { left: Math.min(...lefts), right: Math.max(...rights) };
  const holders = new Set(items.map((it) => it.parentElement)).size;
  const within = (inner) => { if (!inner || !shown(inner)) return true; const b = inner.getBoundingClientRect(); return b.left >= r.left - 1 && b.right <= r.right + 1; };
  const over = items.filter((it) => { const c = it.getBoundingClientRect(); return [...it.querySelectorAll('#subscribe-button, #channel-title, #avatar')].some((e) => { if (!shown(e)) return false; const b = e.getBoundingClientRect(); return b.left < c.left - 1 || b.right > c.right + 1; }); }).length;
  const settings = (() => { try { return JSON.stringify(JSON.parse(document.documentElement.getAttribute('data-ytc-settings')).channels); } catch { return '?'; } })();
  return [
    `${items.length} channels in ${holders} batch(es) | per row: ${[...new Set(rows.slice(0, -1))].join('/') || rows[0]} (last row ${rows[rows.length - 1]}) | rows: ${rows.length} | page height ${document.documentElement.scrollHeight}`,
    `list spans ${Math.round(grid.left)}..${Math.round(grid.right)} of window ${innerWidth} | card ${Math.round(r.width)}x${Math.round(r.height)}`,
    `first card: picture=${shown(first.querySelector('#avatar img'))} name=${shown(first.querySelector('#channel-title'))} button=${shown(first.querySelector('#subscribe-button ytd-subscribe-button-renderer'))} | handle/subscribers=${shown(first.querySelector('#metadata'))} description=${shown(first.querySelector('#description'))}`,
    `parts sticking out of their card: ${over} | page wider than window=${document.documentElement.scrollWidth > innerWidth}`,
    `settings: ${settings}`,
  ].join('\n');
})()
