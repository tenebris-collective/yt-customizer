// Subscription groups in YouTube's side panel (see cleanGroups in settings.js): the groups
// the user made, one row each, under the panel's block of buttons and above the list of
// channels. A click opens the Subscriptions page with the videos of that group; the part
// that shows only those videos is groups-bar.js. The two talk through
//   sessionStorage "ytc-group"   the id of the group that is open ("" = all videos)
//   event "ytc-group-open"       a group was picked here
//   event "ytc-group-changed"    the open group is another one now (sent by groups-bar.js)
//
// The rows are the extension's own elements, not entries in YouTube's data. YouTube fills
// the lists of its panel (#sections, #items, #section-items) by counting what is in them:
// a foreign element there makes it throw away or rebuild the wrong row. So the rows never go
// into one of those lists, only beside them, inside an element that YouTube fills once:
//   - at the end of the block of buttons, after its list; or
//   - where the channels are a folding group of that same block (YouTube's newer build,
//     "fox-layout", see page-guide.js), at the start of that group, above its title.
(() => {
  'use strict';

  const YTC = globalThis.YTC;
  const root = document.documentElement;
  const KEY = 'ytc-group';
  const PAGE = '/feed/subscriptions';
  const GUIDE = 'ytd-guide-renderer';
  const FOLDING = 'ytd-guide-collapsible-section-entry-renderer';

  let settings = null;
  let groups = null; // [{ id, name, … }]; null: not read yet
  let shown = []; // what is listed: the groups, or nothing while this is switched off

  // ---- the rows ----

  // Sizes and colours are those of YouTube's own rows (2026-12). The --ytd-guide-collapse-*
  // values are YouTube's: with them it fades the panel's texts while the panel folds.
  const CSS = `
.ytc-groups{display:block;margin:0;padding:0}
${GUIDE}>.ytc-groups{padding:12px 12px 0}
.ytc-groups>button{all:unset;box-sizing:border-box;position:relative;display:flex;align-items:center;width:calc(100% - 12px);max-width:var(--ytd-guide-collapse-entry-max-width,100%);height:40px;padding:0 12px;border-radius:10px;cursor:pointer;-webkit-tap-highlight-color:transparent;color:var(--yt-sys-color-baseline--text-primary,var(--yt-spec-text-primary,#0f0f0f))}
html[dark] .ytc-groups>button{color:var(--yt-sys-color-baseline--text-primary,var(--yt-spec-text-primary,#f1f1f1))}
.ytc-groups>button>svg{flex:none;width:24px;height:24px;margin-inline-end:24px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linejoin:round;pointer-events:none}
.ytc-groups>button>span{flex:1 1 0;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:start;font:400 14px/20px Roboto,Arial,sans-serif;opacity:var(--ytd-guide-collapse-label-opacity,1);transition:opacity var(--ytd-guide-collapse-label-transition,0s);pointer-events:none}
.ytc-groups>button:hover,.ytc-groups>button[aria-current]{background-color:var(--yt-sys-color-baseline--additive-background,var(--yt-spec-badge-chip-background,rgba(0,0,0,.05)))}
html[dark] .ytc-groups>button:hover,html[dark] .ytc-groups>button[aria-current]{background-color:var(--yt-sys-color-baseline--additive-background,var(--yt-spec-badge-chip-background,rgba(255,255,255,.1)))}
.ytc-groups>button[aria-current]>span{font-weight:500}
.ytc-groups>button[aria-current]>svg .ytc-fill{fill:currentColor}
.ytc-groups>button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.ytc-groups.ytc-round>button{margin-bottom:2px;border-radius:9999px}
@media (prefers-reduced-motion:no-preference){
.ytc-groups.ytc-round>button{transform-origin:24px 50%;transition:scale .1s cubic-bezier(.4,0,0,1)}
.ytc-groups.ytc-round>button:not([aria-current]):hover:not(:active){scale:1.03}
}
`;
  let styleEl = null;
  function addStyle() {
    if (!styleEl) {
      styleEl = document.getElementById('ytc-groups-panel-style') || document.createElement('style');
      styleEl.id = 'ytc-groups-panel-style';
      styleEl.textContent = CSS;
    }
    if (!styleEl.isConnected) root.appendChild(styleEl);
  }

  // The icon: two cards, one behind the other.
  function icon() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const back = document.createElementNS(NS, 'path');
    back.setAttribute('d', 'M7 6V5.5A2 2 0 0 1 9 3.5h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-.5');
    const front = document.createElementNS(NS, 'rect');
    front.setAttribute('class', 'ytc-fill');
    for (const [name, value] of Object.entries({ x: 3, y: 8.5, width: 13, height: 12, rx: 2 })) front.setAttribute(name, value);
    svg.append(back, front);
    return svg;
  }

  // One element for as long as the page lives. It is only ever moved, so there can never be
  // two. (One that an earlier copy of this script left behind, after an update of the
  // extension, goes away.)
  const block = document.createElement('div');
  block.className = 'ytc-groups';
  block.setAttribute('role', 'group');
  block.setAttribute('aria-label', 'Subscription groups');
  const clearOld = () => {
    for (const el of document.querySelectorAll('.ytc-groups')) if (el !== block) el.remove();
  };

  const buttons = new Map(); // group id -> its row

  function fill() {
    for (const [id, button] of buttons) {
      if (shown.some((g) => g.id === id)) continue;
      button.remove();
      buttons.delete(id);
    }
    shown.forEach((group, i) => {
      let button = buttons.get(group.id);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.append(icon(), document.createElement('span'));
        button.addEventListener('click', (event) => {
          if (event.isTrusted) open(group.id);
        });
        buttons.set(group.id, button);
      }
      if (button.lastChild.textContent !== group.name) {
        button.lastChild.textContent = group.name;
        button.title = group.name;
      }
      if (block.children[i] !== button) block.insertBefore(button, block.children[i] || null);
    });
  }

  // ---- where they go ----

  const isHidden = (el) => el.hasAttribute('hidden');
  const childrenOf = (el) => (el ? Array.from(el.children).filter((x) => !isHidden(x)) : []);

  // { parent, first }: inside `parent`, as its first child or as its last. null: not now.
  function spot(guide) {
    const sections = guide.querySelector('#sections');
    if (!sections) return null;
    const top = childrenOf(sections)[0];
    // With every button and the channels switched off the panel is empty. It is empty for a
    // moment on every page load, too, hence the wait (see place).
    if (!top) return guide.hasAttribute('ytc-guide') ? { parent: guide, first: true, wait: true } : null;
    // All buttons switched off: the list of channels is the first thing in the panel.
    if (top.localName === 'ytd-guide-subscriptions-section-renderer') return { parent: top, first: true };
    const items = top.querySelector(':scope > #items');
    if (!items || !items.childElementCount) return null; // not drawn yet
    const folding = childrenOf(items).filter((x) => x.localName === FOLDING);
    if (!folding.length) return { parent: top, first: false };
    // The channels' group is the one whose title opens the Subscriptions page (the tidy
    // panel makes that "All subscriptions"). Signed out there is only a group "More".
    const channels = folding.find((x) => x.querySelector(`:scope > #header a[href="${PAGE}"], :scope > #header a[href="/feed/channels"]`));
    return { parent: channels || folding[folding.length - 1], first: true };
  }

  // Should YouTube one day take the rows out as often as they are put in, this gives up for
  // a while instead of going on without end.
  const MOVES = 40;
  const REST = 3000;
  let moves = 0;
  let movesFrom = 0;
  let later = 0;
  function placeLater(ms) {
    if (later) return;
    later = setTimeout(() => {
      later = 0;
      place(true);
    }, ms);
  }

  function place(waited) {
    if (!shown.length) {
      if (block.isConnected) block.remove();
      return;
    }
    const guide = document.querySelector(GUIDE);
    if (!guide) return;
    watch(guide);
    // the look of YouTube's rows now: fully round and 2 pixels apart, or the older one
    block.classList.toggle('ytc-round', !!guide.querySelector('ytd-guide-entry-renderer[brand-style]'));
    const at = spot(guide);
    if (!at) return;
    const there = block.parentElement === at.parent && (at.first ? at.parent.firstChild === block : at.parent.lastChild === block);
    if (there) return;
    if (at.wait && !waited) {
      placeLater(500);
      return;
    }
    const now = performance.now();
    if (now - movesFrom > REST) {
      movesFrom = now;
      moves = 0;
    }
    if (++moves > MOVES) {
      placeLater(REST);
      return;
    }
    addStyle();
    // (moving an element takes the keyboard's focus from it)
    const focused = block.contains(document.activeElement) ? document.activeElement : null;
    at.parent.insertBefore(block, at.first ? at.parent.firstChild : null);
    if (focused) focused.focus({ preventScroll: true });
  }

  // YouTube's panel is watched for every redrawing. The observer runs before the browser
  // paints, so rows that went with a redrawing are back before anyone can see them gone.
  // Until the panel exists the whole page is watched for it.
  let watched = null;
  const observer = new MutationObserver(() => place());
  function watch(guide) {
    if (watched === guide) return;
    watched = guide;
    observer.disconnect();
    observer.observe(guide, { subtree: true, childList: true, attributes: true, attributeFilter: ['href', 'hidden', 'ytc-guide'] });
  }
  function search() {
    if (watched && watched.isConnected) return;
    watched = null;
    observer.disconnect();
    observer.observe(root, { subtree: true, childList: true });
  }
  function stopWatching() {
    watched = null;
    observer.disconnect();
  }

  // ---- the open group ----

  // Scripts of the page can write there too: only the id of a group that exists counts.
  function active() {
    if (location.pathname !== PAGE) return '';
    let id = '';
    try {
      id = sessionStorage.getItem(KEY) || '';
    } catch {
      // no storage: nothing is highlighted
    }
    return shown.some((g) => g.id === id) ? id : '';
  }

  function mark() {
    const id = active();
    for (const [of, button] of buttons) {
      if (of === id) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  }

  function open(id) {
    if (!shown.some((g) => g.id === id)) return;
    try {
      sessionStorage.setItem(KEY, id);
    } catch {
      // the Subscriptions page opens all the same, with all videos
    }
    document.dispatchEvent(new CustomEvent('ytc-group-open'));
    if (location.pathname === PAGE) {
      mark();
      closeDrawer();
      window.scrollTo(0, 0);
    } else {
      goToPage();
    }
  }

  // Over a video page and in a narrow window the panel lies on top of the page. YouTube
  // closes it when it goes to another page; here the page stays, so its backdrop is clicked.
  function closeDrawer() {
    const drawer = document.querySelector('tp-yt-app-drawer#guide[opened]:not([persistent])');
    const scrim = drawer && drawer.querySelector('#scrim');
    if (scrim) scrim.click();
  }

  // By YouTube's own link to the Subscriptions page, so that the page changes without
  // loading everything again. Where no such link is (its button can be switched off), or it
  // does nothing, by address.
  let leaving = 0;
  function goToPage() {
    const from = location.href;
    const links = Array.from(document.querySelectorAll(
      `${GUIDE} a#endpoint[href="${PAGE}"], ytd-mini-guide-renderer a#endpoint[href="${PAGE}"], ytd-topbar-logo-renderer a#logo[href="${PAGE}"]`,
    )).filter((a) => !a.closest('[hidden]'));
    // (a title above the channels may fold its list instead)
    const link = links.find((a) => !a.closest('#header-entry')) || links[0];
    if (!link) {
      location.assign(PAGE);
      return;
    }
    clearTimeout(leaving);
    leaving = setTimeout(() => {
      leaving = 0;
      if (location.href === from) location.assign(PAGE);
    }, 1500);
    link.click();
  }
  document.addEventListener('yt-navigate-start', () => {
    clearTimeout(leaving);
    leaving = 0;
  });

  // ---- settings and groups ----

  function refresh() {
    const on = !!settings && settings.groups.on && settings.groups.panel;
    shown = on && groups ? groups : [];
    fill();
    mark();
    if (shown.length) search();
    else stopWatching();
    place();
    // page-guide.js works out how many channels fit under the rows
    const count = String(shown.length);
    if ((root.getAttribute('data-ytc-panel-rows') || '0') !== count) {
      if (shown.length) root.setAttribute('data-ytc-panel-rows', count);
      else root.removeAttribute('data-ytc-panel-rows');
      document.dispatchEvent(new CustomEvent('ytc-panel-rows'));
    }
  }

  const failed = (error) => console.error('YT Customizer:', error);

  document.addEventListener('ytc-group-changed', mark);
  document.addEventListener('yt-navigate-finish', () => {
    if (!shown.length) return;
    search();
    place();
    mark();
  });
  window.addEventListener('pageshow', mark);

  YTC.onChange((next) => {
    settings = next;
    refresh();
  });
  YTC.onGroupsChange((next) => {
    groups = next.list;
    refresh();
  });
  clearOld();
  Promise.all([YTC.load(), YTC.loadGroups()]).then(([s, g]) => {
    settings = settings || s;
    groups = groups || g.list;
    refresh();
  }).catch(failed);
})();
