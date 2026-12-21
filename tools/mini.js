// One-screen report of the collapsed side panel (the strip of buttons) for the test browser.
// Prints YouTube's own button names only.
(() => {
  const m = document.querySelector('ytd-mini-guide-renderer');
  if (!m) return 'no collapsed panel on this page';
  const r = m.getBoundingClientRect();
  const cs = getComputedStyle(m);
  const shown = cs.display !== 'none' && r.width > 0 && r.height > 0;
  const entries = [...m.querySelectorAll('ytd-mini-guide-entry-renderer')];
  const names = entries.map((e) => {
    const a = e.querySelector('a');
    const label = (e.innerText || '').trim().split('\n')[0];
    const on = e.hasAttribute('is-active') || e.classList.contains('is-active') || e.hasAttribute('active');
    return (on ? '*' : '') + label + (a && a.getAttribute('href') ? '' : ' (no link)');
  });
  const last = entries.length ? entries[entries.length - 1].getBoundingClientRect() : null;
  const big = document.querySelector('ytd-guide-renderer');
  const heights = [...new Set(entries.map((e) => Math.round(e.getBoundingClientRect().height)))].join('/');
  const icons = entries.filter((e) => { const i = e.querySelector('yt-icon, .yt-icon-shape, svg'); return i && i.getBoundingClientRect().width > 0; }).length;
  return [
    `${location.pathname} | window ${innerWidth}x${innerHeight} | strip shown=${shown} ${Math.round(r.width)}x${Math.round(r.height)} | tidy=${m.hasAttribute('ytc-guide')} off=${m.getAttribute('ytc-guide-off')} | big panel filled=${!!(big && big.querySelector('ytd-guide-entry-renderer'))} tidy=${!!(big && big.hasAttribute('ytc-guide'))}`,
    `${entries.length} buttons: ${names.join(', ')}`,
    `button heights: ${heights} | with an icon: ${icons} | content ${m.scrollHeight}px in ${m.clientHeight}px, can scroll=${m.scrollHeight > m.clientHeight + 1 ? cs.overflowY : 'not needed'} | last button ends at ${last ? Math.round(last.bottom) : '-'} of ${innerHeight}`,
  ].join('\n');
})()
