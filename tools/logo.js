// One-line report of the YouTube logo buttons (top bar, and the one at the top of the side
// panel) for the test browser.
(() => {
  const logos = [...document.querySelectorAll('ytd-topbar-logo-renderer')];
  if (!logos.length) return 'no logo on this page';
  let settings = '?';
  try { settings = String(JSON.parse(document.documentElement.getAttribute('data-ytc-settings')).logoToSubs); } catch { /* keep ? */ }
  return `${location.pathname} | logoToSubs=${settings} | ` + logos.map((el) => {
    const a = el.querySelector('a#logo');
    const where = el.closest('ytd-masthead') ? 'top bar' : 'panel';
    const r = el.getBoundingClientRect();
    return `${where}${r.width > 0 ? '' : ' (not showing)'}: href=${a ? a.getAttribute('href') : '-'} title="${a ? a.getAttribute('title') : '-'}" changed=${el.hasAttribute('ytc-logo')} off=${el.getAttribute('ytc-logo-off')}`;
  }).join(' | ');
})()
