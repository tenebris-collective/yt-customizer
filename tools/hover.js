// One-line report of the hover preview (the small player that starts when the pointer
// rests on a video): is it playing, and what shows over it.
(() => {
  const preview = document.querySelector('ytd-video-preview');
  if (!preview) return 'no hover preview on this page';
  const shown = (el) => {
    if (!el) return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const v = preview.querySelector('video');
  const label = preview.querySelector('ytm-paid-content-overlay-renderer');
  const corner = preview.querySelector('.ytInlinePlayerControlsTopLeftControls');
  const buttons = [...preview.querySelectorAll('yt-inline-player-controls button')].filter(shown).map((b) => b.getAttribute('aria-label')).join(', ');
  const time = preview.querySelector('.ytInlinePlayerControlsTimeDisplay');
  return [
    'preview on screen=' + shown(preview),
    'playing=' + !!(v && !v.paused && v.currentTime > 0),
    'label in data=' + (label ? '"' + label.textContent.trim() + '"' : 'none'),
    'label on screen=' + shown(label),
    'top left corner on screen=' + shown(corner),
    'buttons on screen: ' + (buttons || 'none'),
    'time on screen=' + shown(time),
  ].join(' | ');
})()
