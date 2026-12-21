// One-line report on the list of channels in the tidy side panel, for the test browser:
// how many channels show, whether the panel fits its part of the window, how much room is
// left. Channels are only counted, never named.
// window.__fold = 'toggle' first clicks "Show more" / "Show fewer".
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const guide = document.querySelector('ytd-guide-renderer');
  if (!guide) return 'no side panel';
  const fold = () => guide.querySelector('ytd-guide-collapsible-entry-renderer');
  if (window.__fold === 'toggle') {
    window.__fold = undefined;
    const f = fold();
    const opened = f && f.querySelector('#expanded') && f.querySelector('#expanded').offsetHeight > 0;
    const btn = f && (opened ? f.querySelector('#collapser-item a, #collapser-item') : f.querySelector('#expander-item a, #expander-item'));
    if (!btn) return 'no "Show more" to click';
    btn.click();
    await sleep(1200);
  }
  const view = guide.parentElement;
  const sections = [...guide.querySelectorAll('#sections > *')];
  const last = sections[sections.length - 1];
  const items = last && last.querySelector(':scope > #items');
  const isList = !!(items && items.querySelector(':scope > ytd-guide-collapsible-section-entry-renderer'));
  const f = fold();
  const opened = !!(f && f.querySelector('#expanded') && f.querySelector('#expanded').offsetHeight > 0);
  const shown = isList ? items.querySelectorAll(':scope > ytd-guide-entry-renderer').length : 0;
  const inFold = f ? f.querySelectorAll('#expandable-items ytd-guide-entry-renderer').length : 0;
  const room = view.getBoundingClientRect().height;
  const all = guide.getBoundingClientRect().height;
  let settings = {};
  try { settings = JSON.parse(document.documentElement.getAttribute('data-ytc-settings')).sidebar; } catch { /* none */ }
  return `window ${innerWidth}x${innerHeight} | tidy=${guide.hasAttribute('ytc-guide')} fill=${settings.fill} hidden=[${(settings.hide || []).join(',')}] | blocks: ${sections.length} | list of channels: ${isList ? 'there' : 'NOT there'} | channels showing: ${shown}${opened ? ' + ' + inFold + ' (list opened)' : ''} | "Show more": ${f ? (opened ? 'opened' : 'there') : 'none'} | panel ${Math.round(all)}px in ${Math.round(room)}px: ${all <= room + 0.01 ? 'fits, ' + Math.round(room - all) + 'px free' : 'TOO TALL by ' + Math.round(all - room) + 'px'} | can scroll: ${view.scrollHeight > view.clientHeight}`;
})()
