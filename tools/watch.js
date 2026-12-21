// One-line report of a video page for the test browser:
// which parts are on screen, and where the player sits.
(() => {
  const f = document.querySelector('ytd-watch-flexy');
  if (!f) return 'not a video page';
  const shown = (el) => {
    if (!el) return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) if (getComputedStyle(e).display === 'none') return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const span = (sel) => { const e = f.querySelector(sel); if (!e || !shown(e)) return 'none'; const r = e.getBoundingClientRect(); return `${Math.round(r.left)}..${Math.round(r.right)} (${Math.round(r.width)}x${Math.round(r.height)})`; };
  const mp = f.querySelector('#movie_player');
  const v = mp && mp.querySelector('video');
  const grids = mp ? [...mp.querySelectorAll('.ytp-fullscreen-grid, .html5-endscreen')] : [];
  const hide = (() => { try { return JSON.stringify(JSON.parse(document.documentElement.getAttribute('data-ytc-settings')).hide || '?'); } catch { return '?'; } })();
  return [
    location.pathname + location.search.slice(0, 30),
    'recommendations=' + shown(f.querySelector('#related ytd-watch-next-secondary-results-renderer')),
    'side column=' + span('#secondary'),
    'comments=' + shown(f.querySelector('ytd-comments#comments')),
    'video ended=' + !!(v && v.ended) + ' end grid=' + grids.some(shown) + ' (videos in it: ' + (mp ? mp.querySelectorAll('.ytp-modern-videowall-still, .ytp-videowall-still').length : 0) + ')',
    'player=' + span('#movie_player') + ' picture=' + span('video'),
    'theater=' + f.hasAttribute('theater') + ' two columns=' + f.hasAttribute('is-two-columns_'),
    'page wider than window=' + (document.documentElement.scrollWidth > innerWidth),
    'hide=' + hide,
  ].join(' | ');
})()
