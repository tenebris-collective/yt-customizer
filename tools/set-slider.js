// Run in the popup tab:  node tools/tb.mjs evalfile tools/set-slider.js --tab popup.html
// Moves the sliders the way a user would (set window.__set = { channel: 7, ... } first, or edit below).
(async () => {
  const want = window.__set || {};
  for (const [page, n] of Object.entries(want)) {
    const slider = document.getElementById(page);
    slider.value = String(n);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }
  await new Promise((r) => setTimeout(r, 300));
  const shown = Object.fromEntries([...document.querySelectorAll('input[type=range]')].map((s) => [s.id, document.querySelector(`output[for="${s.id}"]`).textContent]));
  const stored = await chrome.storage.sync.get('settings');
  return JSON.stringify({ shown, stored: stored.settings });
})()
