// The buttons of the saved presets in YouTube's top bar, on the desktop site and on the
// mobile site. Runs on the extension's side, after settings.js.
//
// A preset is a ready-made setup or all the settings as the user saved them (see
// settings.js). Each one that holds something gets a small round button with its letter
// and colour (its name is the tooltip):
//  - on the desktop site left of YouTube's own buttons at the right end of the top bar
//    ("Create", the bell, the account picture);
//  - on the mobile site left of this extension's settings button (the gear), or left of
//    the search button where the gear is switched off.
// A click puts the preset in; the button of the preset that is in use has a ring, and a
// click on that one goes back to how the settings were before. Nothing is added to the
// page while every preset is empty or the buttons are switched off (presets.on).
//
// Everything here depends on how YouTube's top bars were built in 2026-12.
(() => {
  'use strict';

  const { YTC } = globalThis;
  const phone = location.hostname === 'm.youtube.com';
  const BOX = 'ytc-presets';
  const STYLE = 'ytc-presets-style';

  // Where the buttons go: the element they are put in front of.
  // Desktop: the block of YouTube's own buttons at the right end of the top bar.
  // Phone: the gear of this extension if it is in the bar, else the search button.
  const BAR = phone ? 'ytm-mobile-topbar-renderer' : 'ytd-masthead';
  function target() {
    if (!phone) return document.querySelector('ytd-masthead #end > #buttons');
    const row = document.querySelector(`${BAR} .mobile-topbar-header-content`);
    if (!row) return null;
    return row.querySelector(':scope > .ytc-gear') || row.querySelector(':scope > .topbar-button-search-button');
  }

  // The buttons are a little smaller than YouTube's own, so that they read as extras.
  // On a phone the bar has little room: fit() makes the buttons smaller when there are
  // many (down to 18px), and what still does not fit can be pushed sideways.
  // The ring around the preset in use has the colour of the bar's own text, light or dark
  // (on the desktop site YouTube keeps it in a variable, which had two names in 2026-12):
  // the letter's colour is on a <span> inside, so that the button's own is the bar's.
  // (YouTube's mobile top bar lets taps through, pointer-events:none, but for its own
  // buttons: these say that they take taps.)
  const CSS = `.${BOX},.${BOX}>button{pointer-events:auto}\n`
    + `.${BOX}>button{all:unset;pointer-events:auto;box-sizing:border-box;border-radius:50%;cursor:pointer;display:flex;align-items:center;justify-content:center;`
    + 'font-family:Roboto,Arial,sans-serif;font-weight:500;line-height:1;text-align:center;-webkit-tap-highlight-color:transparent;user-select:none}\n'
    + `.${BOX}>button:focus-visible,.${BOX}>button[aria-pressed="true"]{outline:2px solid currentColor;outline-offset:2px}\n`
    + (phone
      ? `.${BOX}{display:flex;align-items:center;gap:5px;flex:0 1 auto;min-width:0;height:48px;padding:0 4px;overflow-x:auto;scrollbar-width:none}\n`
        + `.${BOX}::-webkit-scrollbar{display:none}\n`
        + `.mobile-topbar-header[data-mode="search"] .${BOX}{display:none !important}\n`
        + `.${BOX}>button{flex:none;width:var(--ytc-size,28px);height:var(--ytc-size,28px);font-size:max(11px,calc(var(--ytc-size,28px) / 2))}\n`
      : `.${BOX}{display:flex;align-items:center;gap:8px;flex:none;margin:0 12px 0 8px;color:var(--yt-sys-color-baseline--text-primary,var(--yt-spec-text-primary,inherit))}\n`
        + `.${BOX}>button{flex:none;width:28px;height:28px;font-size:14px}\n`);

  let settings = null;
  let saved = []; // what is saved in each preset, null where nothing is
  let box = null; // the one row of buttons; made when first needed
  let drawn = ''; // what the row shows, as text: redrawn only when that changes

  function wanted() {
    if (!settings || !settings.presets.on) return [];
    return settings.presets.list
      .map((look, i) => ({ ...look, i, kept: saved[i] }))
      .filter((p) => p.i < settings.presets.count && p.kept);
  }

  let pressing = false; // one press at a time
  async function press(i) {
    if (pressing || !settings || !saved[i]) return;
    pressing = true;
    try {
      const next = YTC.pressPreset(settings, saved[i], i, await YTC.loadPresetBack());
      if (!next) return;
      settings = next.settings; // at once: the ring moves with the click
      YTC.save(settings);
      YTC.savePresetBack(next.back);
      place();
    } finally {
      pressing = false;
    }
  }

  function draw(list) {
    const now = JSON.stringify(list.map((p) => [p.i, p.letter, p.color, p.name, YTC.isPreset(settings, p.kept)]));
    if (now === drawn) return;
    drawn = now;
    box.textContent = '';
    for (const p of list) {
      const color = YTC.PRESET_COLORS.find((c) => c.id === p.color) || YTC.PRESET_COLORS[0];
      const button = document.createElement('button');
      button.type = 'button';
      const letter = document.createElement('span');
      letter.textContent = p.letter;
      letter.style.color = color.ink;
      button.appendChild(letter);
      button.style.background = color.value;
      button.title = p.name || `Preset ${p.letter}`;
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', String(YTC.isPreset(settings, p.kept)));
      button.addEventListener('click', (event) => {
        if (!event.isTrusted) return; // a real click or tap, not one a script on the page made
        event.preventDefault();
        event.stopPropagation();
        press(p.i);
      });
      box.appendChild(button);
    }
  }

  // On a phone: the size of the buttons that fits the room the bar has beside YouTube's
  // logo and the other buttons (28px where there is room, 18px at the least). The bar is measured again whenever
  // its size changes: when the page has just loaded it has none yet, and a phone can be turned.
  const GAP = 5;
  let fitted = null; // the bar whose size is watched
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => place()) : null;
  function fit(count) {
    const row = box.parentElement;
    const header = row && row.parentElement;
    if (!header) return;
    if (sizes && header !== fitted) {
      sizes.disconnect();
      fitted = header;
      sizes.observe(header);
    }
    if (!header.clientWidth) return; // not laid out yet
    let used = 8; // the row's own padding
    for (const el of header.children) if (el !== row) used += el.getBoundingClientRect().width;
    // (a page's title in the bar takes what room there is, and shortens itself: it is
    // counted with the little it needs at the least)
    // (and what stands free in the bar, outside the row's flow, takes none: support.js)
    for (const el of row.children) if (el !== box && !el.classList.contains('ytc-mid')) used += el.matches('.mobile-topbar-title') ? Math.min(el.getBoundingClientRect().width, 72) : el.getBoundingClientRect().width;
    const each = Math.floor((header.clientWidth - used - (count - 1) * GAP) / count);
    const size = `${Math.max(18, Math.min(28, each))}px`;
    if (box.style.getPropertyValue('--ytc-size') !== size) box.style.setProperty('--ytc-size', size);
  }

  // Put the row where it belongs, or take it away. Changes the page only where something
  // differs, so it can be called as often as YouTube redraws its top bar.
  function place() {
    const list = wanted();
    // One row only: any other is from a copy of this script that the extension left behind.
    for (const el of document.querySelectorAll(`.${BOX}`)) {
      if (el !== box || !list.length) el.remove();
    }
    if (!list.length) return;
    const before = target();
    if (!before) return;
    if (!document.getElementById(STYLE)) {
      const style = document.createElement('style');
      style.id = STYLE;
      style.textContent = CSS;
      document.documentElement.appendChild(style);
    }
    if (!box) {
      box = document.createElement('div');
      box.className = BOX;
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', 'YT Customizer presets');
    }
    draw(list);
    if (box.nextElementSibling !== before || box.parentNode !== before.parentNode) before.before(box);
    if (phone) fit(list.length);
  }

  // YouTube builds its top bar after the page has loaded, and redraws it now and then
  // (the mobile site empties it when a search is typed). The bar is watched; until there
  // is one, the page's own element around it is.
  let seenBar = null;
  let seenApp = null;
  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      watch();
    });
  });

  function watch() {
    const app = document.querySelector(phone ? 'ytm-app' : 'ytd-app');
    const bar = document.querySelector(BAR);
    if (app !== seenApp || bar !== seenBar) {
      observer.disconnect();
      seenApp = app;
      seenBar = bar;
      if (app) observer.observe(app, { childList: true });
      if (bar) observer.observe(bar, { childList: true, subtree: true });
      else if (!app && document.documentElement) observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    try {
      place();
    } catch (error) {
      console.error('YT Customizer:', error);
    }
  }

  YTC.load().then((s) => { settings = s; watch(); });
  YTC.onChange((s) => { settings = s; watch(); });
  YTC.loadPresets().then((p) => { saved = p; watch(); });
  YTC.onPresetsChange((p) => { saved = p; watch(); });
  document.addEventListener('DOMContentLoaded', watch);
  // Something of this extension in the bar has changed how much room it takes
  // (support.js): the buttons are sized again, at once.
  document.addEventListener('ytc-bar-change', () => {
    try {
      place();
    } catch (error) {
      console.error('YT Customizer:', error);
    }
  });
  window.addEventListener(phone ? 'state-navigateend' : 'yt-navigate-finish', watch);
})();
