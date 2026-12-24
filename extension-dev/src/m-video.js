// YouTube's mobile site (m.youtube.com): Back closes the comments, a "Save" button, live chat.
// Runs in the page's own world, like m-player.js. Three things, each with its own switch:
//
// 1. Back closes an open panel first (phone.backCloses). Comments, the description and the
//    like open in a panel over the page. YouTube makes no step in the browser's history for
//    that, so Back left the video. Here such a step is made when a panel opens. Back then
//    takes that step away and the panel is closed; YouTube's own code does not get to see
//    it, or it would load the page anew. A panel closed in another way (its X, a swipe)
//    has its step taken away as well, so that the next Back leaves the video as usual.
// 2. "Save" in place of "..." under a video (phone.saveButton). The button does what the two
//    taps do: it opens YouTube's own menu, out of sight, and taps "Save" in it. If YouTube's
//    data names no "Save", there is no button and "..." stays (see SAVE_CSS in m-watch.js).
// 3. A "Live chat" button under a live stream (phone.liveChat). The mobile site has no live
//    chat at all (2026-12). YouTube has a page with only the chat, made to be shown inside
//    other pages; a tap on the button shows it under the player. Nothing is loaded before.
//
// Settings arrive from m-content.js in the data-ytc-settings attribute of <html>; how it all
// looks is in m-watch.js. Everything here depends on YouTube's mobile pages as of 2026-12.
(() => {
  'use strict';

  if (window.__ytcmVideoScript) return;
  window.__ytcmVideoScript = true;

  const root = document.documentElement;
  const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
  let on = { back: false, save: false, chat: false };

  function readSettings() {
    let phone = {};
    try {
      phone = (JSON.parse(root.getAttribute('data-ytc-settings')) || {}).phone || {};
    } catch {
      // no settings yet: everything stays off
    }
    on = { back: phone.backCloses === true, save: phone.saveButton === true, chat: phone.liveChat === true };
  }

  const videoHere = () => (location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') || '' : '');

  // ---- Back closes an open panel ----

  const PANEL = 'panel-container ytm-engagement-panel'; // there only while a panel is open
  const PANEL_CLOSE = 'panel-container .ytWebScrimHost button'; // every panel has this one, out of sight
  const MARK = 'ytcPanel'; // in the state of the step in the history that is made here
  const SETTLE_MS = 350; // a panel also closes when a link in it is tapped: time for that page to come

  let chat = null; // the open live chat: { box, id }
  let armed = false; // a step was made for the panel that is open
  let dropping = 0; // when a step was taken away from here, until the browser says it is done
  const panelOpen = () => !!chat || (on.back && !!document.querySelector(PANEL));
  const marked = (state) => !!(state && typeof state === 'object' && state[MARK]);

  function closePanel() {
    if (chat) {
      closeChat();
      return;
    }
    const button = document.querySelector(PANEL_CLOSE);
    if (button) button.click();
  }

  function dropStep() {
    dropping = Date.now();
    history.back();
  }

  let settling = 0;
  function panelsChanged() {
    const open = panelOpen();
    if (open) {
      clearTimeout(settling);
      settling = 0;
      if (armed) return;
      armed = true;
      History.prototype.pushState.call(history, { ...history.state, [MARK]: true }, '');
    } else if (armed && !settling) {
      settling = setTimeout(() => {
        settling = 0;
        if (!armed || panelOpen()) return;
        armed = false;
        // Still on the step made here: take it away. Else another page has come.
        if (marked(history.state)) dropStep();
      }, SETTLE_MS);
    }
  }

  // Registered before any script of YouTube's, so it is asked first.
  window.addEventListener('popstate', (event) => {
    const keep = () => {
      event.stopImmediatePropagation();
      window.dispatchEvent(new Event('ytc-back-kept')); // for m-place.js: no page was changed
    };
    if (dropping) {
      const ours = Date.now() - dropping < 2000;
      dropping = 0;
      if (ours && !marked(event.state)) {
        keep();
        return;
      }
    }
    if (marked(event.state)) {
      // From a menu of YouTube's back to the panel: YouTube closes its menu.
      if (armed && panelOpen()) return;
      // A step left over from a panel that is long closed: go past it.
      keep();
      dropStep();
      return;
    }
    if (!armed) return;
    armed = false;
    clearTimeout(settling);
    settling = 0;
    keep();
    if (panelOpen()) closePanel();
  }, true);

  // ---- "Save" in place of "..." ----

  const META = 'ytm-slim-video-metadata-section-renderer'; // title, channel and buttons; carries YouTube's data for them
  const ACTIONS = '.ytCompactifyVideoActionBarViewModelActionButtons';
  const MORE = 'yt-overflow-menu-button-view-model'; // "..."
  const SAVE_ID = 'id.video.add_to.button'; // YouTube's name for "Save" in the data, the same in all languages
  const MENU = 'bottom-sheet-container';
  const MENU_ROW = 'yt-list-item-view-model';
  const SAVE = 'ytc-save';
  // The bookmark of YouTube's own "Save", redrawn: lines 2 wide.
  const BOOKMARK = 'M5 3h14a1 1 0 0 1 1 1v17l-8-4.8L4 21V4a1 1 0 0 1 1-1z';
  const BUBBLE = 'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z';
  const CROSS = 'M5 5l14 14M19 5L5 19';
  const SVG = 'http://www.w3.org/2000/svg';

  function picture(d) {
    const svg = document.createElementNS(SVG, 'svg');
    for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
    return svg;
  }

  function makeButton(className, label, d, words, tapped) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.setAttribute('aria-label', label);
    button.appendChild(picture(d));
    if (words) button.append(words);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.isTrusted) tapped(); // a real tap, not one a script on the page made
    });
    return button;
  }

  // The words of "Save" in YouTube's menu (it has two forms: saved and not saved).
  function saveWords(meta) {
    try {
      for (const part of meta.data.contents) {
        for (const { buttonViewModel } of part.compactifyVideoActionBarViewModel?.buttons || []) {
          const items = buttonViewModel?.overflowMenuButtonViewModel?.button.buttonViewModel.onTap.innertubeCommand
            .showSheetCommand.panelLoadingStrategy.inlineContent.sheetViewModel.content.listViewModel.listItems || [];
          for (const item of items) {
            const two = item.toggleableListItemViewModel;
            const forms = (two ? [two.defaultListItem, two.toggledListItem] : [item]).map((x) => x?.listItemViewModel).filter(Boolean);
            if (forms.some((x) => x.accessibilityId === SAVE_ID)) return forms.map((x) => x.title?.content).filter(Boolean);
          }
        }
      }
    } catch {
      // not built as expected
    }
    return [];
  }

  let saving = false;
  async function saveTapped() {
    const meta = save.closest(META);
    const more = meta?.querySelector(`${MORE} button`);
    const words = meta ? saveWords(meta) : [];
    if (saving || !more || !words.length) return;
    saving = true;
    root.setAttribute('ytc-saving', ''); // the menu stays out of sight
    try {
      more.click();
      let row = null;
      for (let i = 0; i < 40 && !row; i++) {
        await wait(50);
        row = Array.from(document.querySelectorAll(`${MENU} ${MENU_ROW}`)).find((el) => words.includes(el.textContent.trim())) || null;
      }
      if (row) {
        (row.querySelector('button') || row).click();
        // What YouTube shows next (its lists, a question) must be seen: only the menu itself is waited for.
        for (let i = 0; i < 12 && row.isConnected && row.offsetHeight; i++) await wait(50);
      }
      // No "Save" found: the menu comes into sight, and the user can go on from there.
    } finally {
      root.removeAttribute('ytc-saving');
      saving = false;
    }
  }
  const save = makeButton(SAVE, 'Save', BOOKMARK, '', saveTapped);

  // ---- live chat ----

  const PLAYER_BOX = '#player-container-id';
  const CHAT_BUTTON = 'ytc-chat-button';
  const chatButton = makeButton(CHAT_BUTTON, 'Live chat', BUBBLE, 'Live chat', () => openChat());

  // Is the video of this page live now, or about to be?
  function isLive() {
    try {
      const d = document.getElementById('movie_player').getPlayerResponse().videoDetails;
      return d.videoId === videoHere() && (d.isLive === true || d.isUpcoming === true);
    } catch {
      return false;
    }
  }

  // Is YouTube in its dark look? Told by the colour of its words.
  function isDark() {
    const rgb = getComputedStyle(document.querySelector(`${META} h2`) || document.body).color.match(/\d+/g);
    return !!rgb && Number(rgb[0]) + Number(rgb[1]) + Number(rgb[2]) > 384;
  }

  // From under the player down to the bottom of the screen.
  function fitChat() {
    if (!chat) return;
    const player = document.querySelector(PLAYER_BOX);
    const under = player ? player.getBoundingClientRect().bottom : 0;
    chat.box.style.top = `${Math.round(Math.max(0, Math.min(under, window.innerHeight * 0.6)))}px`;
  }

  function openChat() {
    const id = videoHere();
    if (chat || !/^[\w-]{11}$/.test(id)) return;
    const dark = isDark();
    const box = document.createElement('div');
    box.className = `ytc-chat${dark ? ' ytc-dark' : ''}`;
    const head = document.createElement('div');
    head.append('Live chat', makeButton('ytc-chat-close', 'Close', CROSS, '', closeChat));
    const frame = document.createElement('iframe');
    frame.title = 'Live chat';
    // The address YouTube gives for showing a chat inside another page.
    frame.src = `https://www.youtube.com/live_chat?v=${id}&embed_domain=${location.hostname}${dark ? '&dark_theme=1' : ''}`;
    box.append(head, frame);
    document.body.appendChild(box);
    chat = { box, id };
    fitChat();
    panelsChanged();
  }

  function closeChat() {
    if (!chat) return;
    chat.box.remove(); // the chat stops loading, too
    chat = null;
    panelsChanged();
  }

  // ---- keeping it all in place ----

  // YouTube hands the buttons their data a moment after it has drawn them, and nothing on
  // the page changes then: so for a while after a video has opened, it is looked at again.
  const TRIES = 40;
  const TRY_MS = 250;
  let tried = { id: '', times: 0 };
  let trying = 0;
  function again(id) {
    if (tried.id !== id) tried = { id, times: 0 };
    if (trying || tried.times >= TRIES) return;
    tried.times += 1;
    trying = setTimeout(() => { trying = 0; look(); }, TRY_MS);
  }

  // Changes the page only where something differs, so it can run after every change of it.
  function place() {
    const id = videoHere();
    if (chat && (chat.id !== id || !on.chat)) closeChat();
    const meta = id ? document.querySelector(META) : null;
    const more = meta && meta.querySelector(`${ACTIONS}>${MORE}`);
    if (on.save && more && saveWords(meta).length) {
      if (more.nextElementSibling !== save) more.after(save);
    } else if (save.isConnected) {
      save.remove();
    }
    if (on.chat && meta && isLive()) {
      if (meta.lastElementChild !== chatButton) meta.append(chatButton);
    } else if (chatButton.isConnected) {
      chatButton.remove();
    }
    if (id && on.save && !save.isConnected) again(id);
  }

  let queued = false;
  function look() {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      try {
        watch();
        place();
        panelsChanged();
      } catch (error) {
        console.error('YT Customizer:', error);
      }
    }, 100);
  }

  // The app's element holds the video's page and the place where panels open, but not the
  // player, whose clock would call this all the time. Until it is there, the whole
  // document is watched for it.
  const observer = new MutationObserver(look);
  let seen = null;
  function watch() {
    const app = document.querySelector('ytm-app') || document;
    if (app === seen) return;
    seen = app;
    observer.disconnect();
    observer.observe(app, { childList: true, subtree: true });
  }

  readSettings();
  document.addEventListener('ytc-settings', () => { readSettings(); look(); });
  document.addEventListener('DOMContentLoaded', look);
  look();
  window.addEventListener('state-navigateend', look);
  window.addEventListener('resize', fitChat);
  // Media events do not bubble, but they can be caught on their way down. The player knows
  // only now whether a video is live.
  for (const type of ['loadeddata', 'playing']) document.addEventListener(type, look, true);
})();
