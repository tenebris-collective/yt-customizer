// One-screen report on YouTube's side panel, for:  node tools/tb.mjs evalfile tools/guide.js
// Subscribed channels are only counted, never named.
(() => {
  const guide = document.querySelector('ytd-guide-renderer');
  if (!guide) return 'no side panel element at ' + location.pathname;
  const isChannel = (href) => /^\/(@|channel\/|c\/|user\/)/.test(href || '');
  const out = [];
  const footer = guide.querySelector('#footer');
  out.push(`${location.pathname} | tidy=${guide.hasAttribute('ytc-guide')} off=${guide.getAttribute('ytc-guide-off')} | panel visible=${guide.offsetParent !== null} | footer visible=${!!footer && footer.offsetParent !== null} | settings=${document.documentElement.getAttribute('data-ytc-settings')}`);
  let n = 0;
  for (const sec of guide.querySelectorAll('#sections > *')) {
    n++;
    const names = [];
    let channels = 0;
    for (const e of sec.querySelectorAll('ytd-guide-entry-renderer')) {
      if (e.offsetParent === null) continue;
      const a = e.querySelector('a');
      const href = a ? a.getAttribute('href') : null;
      const title = ((e.querySelector('.title') || {}).textContent || '').trim();
      const header = e.hasAttribute('is-header');
      // A channel has a picture in its data, a button has an icon. (Told from the data: the
      // element itself can still hold the icon of a button it showed before.)
      const d = (e.polymerController || e).data || {};
      if (d.thumbnail || (isChannel(href) && !d.icon)) { channels++; continue; }
      names.push((e.hasAttribute('active') ? '*' : '') + (header ? '[' + title + ']' : title));
    }
    const head = sec.querySelector('h3:not([hidden]) #guide-section-title');
    const border = getComputedStyle(sec).borderBottomWidth;
    out.push(`  ${n}. ${head ? '"' + head.textContent.trim() + '": ' : ''}${names.join(', ')}${channels ? ' + ' + channels + ' channels' : ''}  (line under it: ${border})`);
  }
  return out.join('\n');
})()
