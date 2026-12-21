// The notice that asks for support, on the desktop site and on the mobile site. Runs on
// the extension's side, after settings.js (the rules are written there, beside
// SUPPORT_URL: when the notice is due, and that nothing happens while there is no
// address to support the extension at).
//
// The notice is a small card in a corner of the page. It never covers a video: it does
// not show on a video's page, on Shorts or while something is full screen. It shows
// once when it is due; "Later" (or the cross) puts it off until the next time, "Don't
// ask again" ends it for good.
//
// The picture is a small button in YouTube's top bar, in the middle of the room that
// the bar leaves free: on the desktop site between the search box and the buttons at the
// right end, on the mobile site between YouTube's logo and the buttons. Where that room
// is too small for it, it stands left of the preset buttons (see presets.js). A click
// opens the address.
(() => {
  'use strict';

  const { YTC } = globalThis;
  if (!YTC.SUPPORT_URL) return;

  const phone = location.hostname === 'm.youtube.com';
  const ID = 'ytc-support';
  const STYLE = 'ytc-support-style';
  const MINUTE = 60000;
  const SETTLE = 4000; // after a page starts to load: let it draw first

  // Its own dark card on any page, light or dark. Everything is set here, so that
  // YouTube's styles for buttons and text do not reach in.
  const CSS = `#${ID}{all:initial;position:fixed;z-index:2147483000;box-sizing:border-box;`
    + (phone ? 'left:12px;right:12px;bottom:72px;' : 'right:24px;bottom:24px;width:340px;')
    + 'padding:14px 16px 12px;border-radius:12px;background:#1f1f1f;color:#f1f1f1;border:1px solid rgba(255,255,255,.16);'
    + 'box-shadow:0 6px 24px rgba(0,0,0,.45);font:400 14px/1.45 Roboto,Arial,sans-serif;display:block}\n'
    + `#${ID} *{all:unset;box-sizing:border-box;font:inherit;color:inherit}\n`
    + `#${ID} .head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;font-weight:500;font-size:15px}\n`
    + `#${ID} .close{cursor:pointer;width:28px;height:28px;margin:-6px -8px -6px 8px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:18px;color:#aaa}\n`
    + `#${ID} .close:hover{background:rgba(255,255,255,.1);color:#f1f1f1}\n`
    + `#${ID} p{display:block;color:#ddd}\n`
    + `#${ID} .row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-top:12px}\n`
    + `#${ID} .row>*{cursor:pointer;height:${phone ? 40 : 34}px;padding:0 14px;border-radius:18px;display:flex;align-items:center;font-weight:500;color:#aaa}\n`
    + `#${ID} .row>*:hover{background:rgba(255,255,255,.1);color:#f1f1f1}\n`
    + `#${ID} .row>.yes{background:#f1f1f1;color:#0f0f0f}\n`
    + `#${ID} .row>.yes:hover{background:#fff;color:#0f0f0f}\n`
    + `#${ID} .row>.never{margin-left:auto;padding:0 8px;font-weight:400}\n`
    + `#${ID} :focus-visible{outline:2px solid #f1f1f1;outline-offset:2px}\n`;

  const busy = () => !!document.fullscreenElement || (!YTC.SUPPORT_TEST && /^\/(watch|shorts|live)(\/|$)/.test(location.pathname));

  function button(label, kind, act) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = kind;
    b.textContent = label;
    b.addEventListener('click', (event) => {
      if (!event.isTrusted) return; // a real click or tap, not one a script on the page made
      event.preventDefault();
      event.stopPropagation();
      act();
    });
    return b;
  }

  function show() {
    const card = document.createElement('div');
    card.id = ID;
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Support YT Customizer');
    // (the rules sit outside the card: inside, its own "unset everything" would show them as text)
    if (!document.getElementById(STYLE)) {
      const style = document.createElement('style');
      style.id = STYLE;
      style.textContent = CSS;
      document.documentElement.appendChild(style);
    }
    const away = () => card.remove();

    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('span');
    title.textContent = 'YT Customizer';
    const close = button('\u00d7', 'close', away);
    close.setAttribute('aria-label', 'Later');
    head.append(title, close);

    const text = document.createElement('p');
    text.textContent = 'This extension is free: no ads, nothing collected. If you like it, you can support it with a one-time or a monthly donation.';

    const row = document.createElement('div');
    row.className = 'row';
    row.append(
      button('Support', 'yes', () => {
        window.open(YTC.SUPPORT_URL, '_blank', 'noopener');
        away();
      }),
      button('Later', 'later', away),
      button('Don\u2019t ask again', 'never', () => {
        YTC.supportNever();
        away();
      }),
    );
    card.append(head, text, row);
    (document.body || document.documentElement).appendChild(card);
  }

  // Show the notice if it is due and the page is a calm one. From the moment it shows
  // it counts as asked: it is not shown again on the next page.
  let shown = false;
  async function look(state) {
    if (shown || document.visibilityState !== 'visible' || busy() || document.getElementById(ID)) return;
    if (!YTC.supportDue(state || await YTC.loadSupport())) return;
    if (shown || busy()) return;
    shown = true;
    await YTC.supportAsked();
    show();
  }

  // ---- the picture in the top bar ----
  const EMOTE = 'ytc-support-emote';
  const EMOTE_STYLE = 'ytc-support-emote-style';
  const MID = 'ytc-mid'; // the picture stands free in the middle (presets.js leaves it out of its sums)
  const TALL = phone ? 28 : 32;
  const ROOM = 12; // free room the picture wants on each side, to stand in the middle
  const EMOTE_CSS = `.${EMOTE}{all:unset;pointer-events:auto;box-sizing:border-box;flex:none;display:flex;align-items:center;cursor:pointer;`
    + `border-radius:6px;-webkit-tap-highlight-color:transparent;${phone ? 'margin:0 2px' : 'margin:0 0 0 8px'}}\n`
    + `.${EMOTE}.${MID}{position:absolute;margin:0;z-index:1}\n`
    + `.${EMOTE}>img{display:block;height:${TALL}px;width:auto;border-radius:4px}\n`
    + `.${EMOTE}:focus-visible{outline:2px solid currentColor;outline-offset:2px}\n`
    + (phone ? `.mobile-topbar-header[data-mode="search"] .${EMOTE}{display:none !important}\n` : '');

  // The element the picture is put in front of: the preset buttons, or what those are
  // put in front of (presets.js).
  function emotePlace() {
    const presets = document.querySelector('.ytc-presets');
    if (presets) return presets;
    if (!phone) return document.querySelector('ytd-masthead #end > #buttons');
    const row = document.querySelector('ytm-mobile-topbar-renderer .mobile-topbar-header-content');
    return row && (row.querySelector(':scope > .ytc-gear') || row.querySelector(':scope > .topbar-button-search-button'));
  }

  // The free room of the top bar, as the page shows it now: { left, right, top, bottom },
  // or null where the bar is not the one this was written for (2026-12).
  // Desktop: from the block with the search box to the first thing in the block at the
  // right end. Phone: from YouTube's logo (or a page's title) to the first button.
  function emoteRoom() {
    const shown = (el) => el !== emote && el.getBoundingClientRect().width > 0;
    let bar;
    let left = [];
    let right = [];
    if (!phone) {
      bar = document.querySelector('ytd-masthead #container');
      const center = bar && bar.querySelector(':scope > #center');
      const end = bar && bar.querySelector(':scope > #end');
      if (!center || !end) return null;
      left = [center];
      right = [...end.children];
    } else {
      bar = document.querySelector('ytm-mobile-topbar-renderer .mobile-topbar-header');
      const row = bar && bar.querySelector(':scope > .mobile-topbar-header-content');
      if (!row) return null;
      const title = (el) => el.matches('.mobile-topbar-title');
      left = [...bar.children].filter((el) => el !== row).concat([...row.children].filter(title));
      right = [...row.children].filter((el) => !title(el));
    }
    left = left.filter(shown);
    right = right.filter(shown);
    if (!left.length || !right.length) return null;
    const box = bar.getBoundingClientRect();
    return {
      left: Math.max(...left.map((el) => el.getBoundingClientRect().right)),
      right: Math.min(...right.map((el) => el.getBoundingClientRect().left)),
      top: box.top,
      bottom: box.bottom,
    };
  }

  // Stand the picture in the middle of the free room, or leave it in the row.
  // On a phone the preset buttons size themselves by the room the row has (presets.js),
  // and the picture takes room there only while it is in the row. So each way is tried
  // with the buttons sized for it: they are told at once, with BAR_CHANGE. That is done
  // only when the bar has changed (emoteSeen), not on every look.
  const BAR_CHANGE = 'ytc-bar-change';
  let emoteStood = ''; // the bar as it was when the picture was last stood (phone)
  function emoteSeen() {
    const bar = document.querySelector('ytm-mobile-topbar-renderer .mobile-topbar-header');
    const row = bar && bar.querySelector(':scope > .mobile-topbar-header-content');
    if (!row) return 'none';
    const wide = (el) => Math.round(el.getBoundingClientRect().width);
    const presets = row.querySelector(':scope > .ytc-presets');
    return [innerWidth, location.pathname, row.children.length, presets ? presets.children.length : 0,
      ...[...bar.children].filter((el) => el !== row).map(wide),
      ...[...row.children].filter((el) => el.matches('.mobile-topbar-title')).map(wide)].join(' ');
  }
  function emoteMid(on) {
    emote.classList.toggle(MID, on);
    if (phone) document.dispatchEvent(new Event(BAR_CHANGE));
  }
  function emoteStand() {
    if (phone) {
      const seen = emoteSeen();
      if (seen === emoteStood) return;
      emoteStood = seen;
    }
    emoteMid(true);
    const room = emoteRoom();
    const parent = emote.offsetParent;
    const size = emote.getBoundingClientRect();
    if (!room || !parent || room.right - room.left < size.width + 2 * ROOM) {
      emoteMid(false);
      emote.style.left = '';
      emote.style.top = '';
      return;
    }
    const from = parent.getBoundingClientRect();
    const left = `${Math.round((room.left + room.right - size.width) / 2 - from.left - parent.clientLeft)}px`;
    const top = `${Math.round((room.top + room.bottom - size.height) / 2 - from.top - parent.clientTop)}px`;
    if (emote.style.left !== left) emote.style.left = left;
    if (emote.style.top !== top) emote.style.top = top;
  }

  let emote = null; // the button, while a picture shows
  let emoteWhich = -1;
  let emoteState = null; // what is kept about the reminders, as last read
  let emoteTimer = 0;

  // Put the picture up, keep it in its place (YouTube redraws its top bar) or take it
  // away, by what is due now.
  function emoteLook() {
    const which = emoteState ? YTC.supportEmote(emoteState) : -1;
    if (which < 0) {
      if (emote) emote.remove();
      emote = null;
      emoteWhich = -1;
      clearInterval(emoteTimer);
      emoteTimer = 0;
      return;
    }
    if (!emoteTimer) emoteTimer = setInterval(emoteLook, 1000);
    const before = emotePlace();
    if (!before) return;
    if (!document.getElementById(EMOTE_STYLE)) {
      const style = document.createElement('style');
      style.id = EMOTE_STYLE;
      style.textContent = EMOTE_CSS;
      document.documentElement.appendChild(style);
    }
    if (!emote || emoteWhich !== which) {
      if (emote) emote.remove();
      const picture = YTC.SUPPORT_EMOTES[which];
      emote = document.createElement('button');
      emote.type = 'button';
      emote.className = EMOTE;
      emote.title = 'Support YT Customizer';
      emote.setAttribute('aria-label', emote.title);
      const img = document.createElement('img');
      img.alt = '';
      img.width = Math.round(picture.w * TALL / picture.h);
      img.height = TALL;
      img.src = YTC.supportEmoteUrl(which);
      emote.appendChild(img);
      emote.addEventListener('click', (event) => {
        if (!event.isTrusted) return; // a real click or tap, not one a script on the page made
        event.preventDefault();
        event.stopPropagation();
        window.open(YTC.SUPPORT_URL, '_blank', 'noopener');
      });
      emoteWhich = which;
    }
    for (const el of document.querySelectorAll(`.${EMOTE}`)) if (el !== emote) el.remove();
    if (emote.nextElementSibling !== before || emote.parentNode !== before.parentNode) {
      before.before(emote);
      emoteStood = '';
    }
    emoteStand();
  }
  window.addEventListener('resize', () => {
    if (emote) emoteNow(emoteState);
  });

  function emoteNow(state) {
    emoteState = state;
    try {
      emoteLook();
    } catch (error) {
      console.error('YT Customizer:', error);
    }
  }
  YTC.loadSupport().then(emoteNow);
  YTC.onSupportChange(emoteNow);

  // The card leaves when a video is opened from the page it is on.
  window.addEventListener(phone ? 'state-navigateend' : 'yt-navigate-finish', () => {
    const card = document.getElementById(ID);
    if (card && busy()) card.remove();
  });

  setInterval(async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const state = await YTC.supportMinute();
      emoteNow(state);
      look(state);
    } catch {
      // the extension was reloaded under this page: its next load counts again
    }
  }, MINUTE);

  const first = () => setTimeout(() => look().catch(() => {}), SETTLE);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', first);
  else first();
})();
