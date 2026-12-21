// Content script for YouTube's mobile site (m.youtube.com), extension side.
// The mobile site is a different build from the desktop one (other elements, other
// data), so it has its own files; content.js and the page*.js files are for the desktop
// site only.
//
// This file is the common part. It reads the settings and the lists, hands them to the
// page scripts (m-cards.js, m-player.js, m-bar.js) the same way content.js does on the
// desktop site, and keeps one <style> element filled with the rules that m-feeds.js and
// m-watch.js make. Those two files run before this one and put into YTCM:
//   YTCM.css     functions (settings, lists) => style rules as text
//   YTCM.status  name => function (settings, lists) => the state of one feature on this
//                page, for the settings page ('on', 'changed', 'none' as in content.js)
//   YTCM.onApply functions (settings, lists) called after every change of either
(() => {
  'use strict';

  const { YTC } = globalThis;
  const M = (globalThis.YTCM ??= {});
  M.css ??= [];
  M.status ??= {};
  M.onApply ??= [];

  const api = globalThis.browser ?? globalThis.chrome;
  const root = document.documentElement;
  let current = null;
  let lists = YTC.cleanLists(null);
  let styleEl = null;

  // One broken rule maker must not take the others with it.
  function each(fns, ...args) {
    return fns.map((fn) => {
      try {
        return fn(...args);
      } catch (error) {
        console.error('YT Customizer:', error);
        return '';
      }
    });
  }

  function paint() {
    if (!current) return;
    if (!styleEl) {
      // After an update of the extension a browser can start this script anew in a page
      // that is open: the style element of the earlier copy is then taken over, so that
      // its rules do not stay behind for good.
      styleEl = document.getElementById('ytc-style') || document.createElement('style');
      styleEl.id = 'ytc-style';
    }
    styleEl.textContent = each(M.css, current, lists).join('');
    if (!styleEl.isConnected) root.appendChild(styleEl);
    each(M.onApply, current, lists);
  }

  // The app opens YouTube with "#ytc-start" at the end of the address: the sign that this
  // is the app starting, not the user opening Home. Only then does the start page apply.
  let started = false;
  function startPage() {
    if (started || location.hash !== '#ytc-start') return;
    started = true;
    if (current.phone.start === 'subscriptions') location.replace('/feed/subscriptions');
    else history.replaceState(history.state, '', location.pathname + location.search);
  }

  function apply(settings) {
    current = settings;
    root.setAttribute('data-ytc-settings', JSON.stringify(settings));
    document.dispatchEvent(new CustomEvent('ytc-settings'));
    paint();
    startPage();
  }

  function applyLists(next) {
    lists = next;
    root.setAttribute('data-ytc-lists', JSON.stringify(lists));
    document.dispatchEvent(new CustomEvent('ytc-lists'));
    paint();
  }

  // ---- what the page scripts ask to be remembered (as in content.js) ----

  // m-cards.js saw a blocked channel on a card and knows more about it than the list does
  // (the user typed only a name or a handle): fill in what is missing.
  document.addEventListener('ytc-learn', (event) => {
    // (the event comes from the page, where any script can send one: only what
    // cleanLists() lets through is taken, an id that looks like one and so on)
    let seen = null;
    try { seen = YTC.cleanLists({ channels: [JSON.parse(event.detail)] }).channels[0]; } catch { return; }
    if (!seen) return;
    const name = seen.name.toLowerCase();
    const channels = lists.channels.map((c) => {
      const same = (c.id && c.id === seen.id) || (c.handle && c.handle === seen.handle) || (!c.id && !c.handle && c.name.toLowerCase() === name);
      return same ? { id: c.id || seen.id || '', handle: c.handle || seen.handle || '', name: seen.name || c.name || '' } : c;
    });
    if (JSON.stringify(channels) === JSON.stringify(lists.channels)) return;
    lists = YTC.cleanLists({ ...lists, channels }); // at once: the next change builds on this one
    YTC.saveLists(lists);
  });

  // m-player.js: the user chose a speed while watching a video of this channel
  // (speed 0: back to the usual one, so the channel is forgotten).
  document.addEventListener('ytc-speed', (event) => {
    let chosen = null;
    try { chosen = JSON.parse(event.detail); } catch { return; }
    if (!chosen || typeof chosen.id !== 'string' || !/^UC[\w-]{10,}$/.test(chosen.id)) return;
    const speeds = { ...lists.speeds };
    delete speeds[chosen.id];
    if (chosen.speed) speeds[chosen.id] = chosen.speed;
    lists = YTC.cleanLists({ ...lists, speeds }); // at once: the next change builds on this one
    YTC.saveLists(lists);
  });

  function fromPage(name) {
    try {
      const raw = root.getAttribute(name);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  // The settings page asks what state this page is in.
  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'ytc-status') return;
    const status = { phone: true, here: YTC.cleanLists({ channels: [fromPage('data-ytc-here')] }).channels[0] || null }; // (cleaned: the page wrote it)
    for (const [name, fn] of Object.entries(M.status)) {
      try {
        status[name] = current ? fn(current, lists) : 'none';
      } catch {
        status[name] = 'changed';
      }
    }
    sendResponse(status);
  });

  // A copy loaded from a folder keeps itself up to date (see background.js).
  function checkForUpdate() {
    try {
      api.runtime.sendMessage({ type: 'ytc-dev-check' }).catch(() => {});
    } catch {
      // This copy of the script was left behind when the extension reloaded.
    }
  }

  YTC.load().then(apply);
  YTC.onChange(apply);
  YTC.loadLists().then(applyLists);
  YTC.onListsChange(applyLists);
  checkForUpdate();
})();
