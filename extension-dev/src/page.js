// Page script (runs inside YouTube's own JavaScript world).
//
// YouTube decides the number of videos per row in its grid component and then arranges
// everything around that number: which video starts a row, where shelves (Shorts, news)
// go, how many videos are held back so a row is not left half empty, how large the text
// under a video is. Changing only the width of the videos with a style rule leaves all of
// that wrong, so this script makes YouTube's own layout code work with the number the user
// chose. YouTube then lays the page out itself, exactly as if it had picked that number.
//
// Settings arrive from content.js in the data-ytc-settings attribute of <html>.
//
// Everything here depends on the inside of YouTube's code as it was in 2026-12. Each step
// checks that what it needs is there; when it is not, the grid is flagged (ytc-fallback)
// and the plain style rules in content.js take over for it.
(() => {
  'use strict';

  if (window.__ytcPageScript) return;
  window.__ytcPageScript = true;

  const GRID = 'ytd-rich-grid-renderer';
  const SHELF = 'ytd-rich-shelf-renderer';
  const MARK = 'ytc-per-row'; // on a grid: YouTube is using the user's number
  const FALLBACK = 'ytc-fallback'; // on a grid: it is not, style rules must do it
  const READY = 'ytc-page'; // on <html>: this script has taken hold of YouTube's grid code
  const PAGE_OF_SUBTYPE = { home: 'home', subscriptions: 'subscriptions', channels: 'channel' };

  let perRow = {};

  // The layout pass under way, when it has a number to enforce:
  //   ctrl     the component being laid out (a grid or a shelf)
  //   unit     the user's videos per row
  //   count()  the items per row for this component, given YouTube's own number
  //   n        the result of count(), once known
  //   inNew    YouTube's newer routine is running
  //   stored   that routine has stored its number
  //   minWidth, used   see the older routine below
  let pass = null;

  function readSettings() {
    try {
      const raw = document.documentElement.getAttribute('data-ytc-settings');
      perRow = (raw && JSON.parse(raw).perRow) || {};
    } catch {
      perRow = {};
    }
  }

  // ---- which grids, and what number ----

  // The kind of page a grid belongs to; null for grids that are left alone
  // (Shorts grids, the list beside a playing video, other pages).
  function pageOf(grid) {
    const host = grid.hostElement;
    if (!host) return null;
    if (grid.isShortsGrid || grid.isShortsGridSlim || grid.isCompactGrid || grid.isShortsPanel || grid.isWatch) return null;
    const browse = host.closest('ytd-browse');
    if (!browse) return null;
    const subtype = browse.getAttribute('page-subtype');
    if (subtype) return PAGE_OF_SUBTYPE[subtype] || null;
    // The page has not been labelled yet: go by the address.
    const path = location.pathname;
    if (path === '/') return 'home';
    if (path === '/feed/subscriptions') return 'subscriptions';
    if (/^\/(@|channel\/|c\/|user\/)/.test(path)) return 'channel';
    return null;
  }

  function wantedFor(grid) {
    const page = pageOf(grid);
    const n = page ? Number(perRow[page]) : 0;
    return Number.isInteger(n) && n >= 1 && n <= 12 ? n : 0;
  }

  // After each layout pass of a grid, record on it what happened:
  //   ytc-per-row="N"   YouTube laid it out with the user's number
  //   ytc-fallback      it should have, but YouTube used another number
  function mark(grid, n) {
    const host = grid.hostElement;
    if (!host) return;
    const laidOut = !!(grid.data && grid.data.contents && grid.containerWidth);
    if (n && grid.elementsPerRow === n) {
      host.setAttribute(MARK, String(n));
      host.removeAttribute(FALLBACK);
    } else {
      host.removeAttribute(MARK);
      if (n && laidOut) host.setAttribute(FALLBACK, '');
      else host.removeAttribute(FALLBACK);
    }
  }

  // ---- YouTube's newer layout routine (Home, Subscriptions, and the shelves in them) ----
  //
  // Components that have a "sizing" are laid out by refreshGridLayoutNew(). It gets the
  // items per row from an internal function that cannot be reached from here and never
  // gives more than 6 videos, stores the result in the component's elementsPerRow,
  // itemWidth and typographyBump, and arranges things from those. So such a component gets
  // setters of our own for the three properties, which, only while that routine runs, store
  // the user's number (and the width and text size that go with it) in place of YouTube's.

  const natives = new WeakMap(); // component -> the number YouTube itself last came up with
  const applied = new WeakMap(); // component -> the user's number that was last stored on it
  const shadowed = new WeakSet();

  function accessorOf(obj, name) {
    for (let p = Object.getPrototypeOf(obj); p; p = Object.getPrototypeOf(p)) {
      const d = Object.getOwnPropertyDescriptor(p, name);
      if (d) return d.get && d.set ? d : null;
    }
    return null;
  }

  // Put our own getter and setter on one property of one component. It may be a managed
  // property (getter and setter inherited from YouTube's class, which we pass through to)
  // or a plain value (which is then kept here).
  function intercept(ctrl, name, onGet, onSet) {
    const inherited = accessorOf(ctrl, name);
    let plain = inherited ? undefined : ctrl[name];
    const read = () => (inherited ? inherited.get.call(ctrl) : plain);
    const write = (value) => {
      if (inherited) inherited.set.call(ctrl, value);
      else plain = value;
    };
    Object.defineProperty(ctrl, name, {
      configurable: true,
      enumerable: true,
      get() { return onGet ? onGet(read) : read(); },
      set(value) { onSet(value, write); },
    });
  }

  function current(ctrl) {
    return pass && pass.ctrl === ctrl && pass.inNew ? pass : null;
  }

  // What this script does inside YouTube's own layout routine must never stop that
  // routine: if one of our sums fails (YouTube changed something they read), YouTube's own
  // value is used and the page lays itself out as without the extension. Said once.
  let complained = false;
  function oops(error) {
    if (complained) return;
    complained = true;
    console.error('YT Customizer (videos per row):', error);
  }
  function safe(fn, otherwise) {
    try {
      return fn();
    } catch (error) {
      oops(error);
      return otherwise;
    }
  }

  // How wide one item is when n share the component's width; the same sum YouTube does.
  function widthFor(ctrl, n) {
    const total = ctrl.containerWidth;
    const gap = total >= 600 ? 16 : 8;
    const max = parseFloat(getComputedStyle(ctrl.hostElement).getPropertyValue('--ytd-rich-grid-item-max-width')) || Infinity;
    return Math.min(Math.max((total - gap * (n - 1)) / n, 0), max);
  }

  function shadow(ctrl) {
    if (shadowed.has(ctrl)) return;
    shadowed.add(ctrl);

    intercept(ctrl, 'elementsPerRow',
      (read) => {
        // The routine first compares the stored number with its own, to see whether anything
        // changed. Until it stores a new one, answer with its own previous number, so that it
        // redoes the layout only when its own number changes, exactly as without us. If the
        // user's number is not the one stored yet, answer with something that never matches.
        const a = current(ctrl);
        if (!a || a.stored) return read();
        return natives.has(ctrl) && applied.get(ctrl) === a.unit ? natives.get(ctrl) : NaN;
      },
      (value, write) => {
        write(safe(() => {
          const a = current(ctrl);
          if (!a) return value;
          const n = a.count(value);
          if (!Number.isInteger(n) || n < 1) return value;
          natives.set(ctrl, value);
          applied.set(ctrl, a.unit);
          a.stored = true;
          a.n = n;
          return n;
        }, value));
      });

    // Set right after elementsPerRow, so the number is known by then.
    intercept(ctrl, 'itemWidth', null, (value, write) => {
      write(safe(() => {
        const a = current(ctrl);
        const width = a && a.stored ? widthFor(ctrl, a.n) : value;
        return Number.isFinite(width) ? width : value;
      }, value));
    });

    // YouTube enlarges the text under videos that come out wider than 400px.
    intercept(ctrl, 'typographyBump', null, (value, write) => {
      write(safe(() => {
        const a = current(ctrl);
        return a && ctrl.containerWidth >= 600 ? widthFor(ctrl, a.unit) > 400 : value;
      }, value));
    });
  }

  // ---- grids ----
  //
  // Older routine (channel pages): refreshGridLayout() asks getRichItemMinWidth() for the
  // narrowest allowed video and passes that to calcElementsPerRow() to get the videos per
  // row. That one call is recognised by its argument and answered with the user's number.
  //
  // Newer routine: refreshGridLayout() hands over to refreshGridLayoutNew(), which is
  // wrapped only to know when it is running; the setters above do the rest.

  let gridPatched = false;

  function patchGrid(ctrl) {
    if (gridPatched) return true;
    let proto = Object.getPrototypeOf(ctrl);
    while (proto && !Object.prototype.hasOwnProperty.call(proto, 'refreshGridLayout')) proto = Object.getPrototypeOf(proto);
    if (!proto) return false;
    const { refreshGridLayout, refreshGridLayoutNew, getRichItemMinWidth, calcElementsPerRow } = proto;
    if (typeof refreshGridLayout !== 'function' || typeof getRichItemMinWidth !== 'function' || typeof calcElementsPerRow !== 'function') return false;

    proto.refreshGridLayout = function (...args) {
      const outer = pass;
      const unit = safe(() => wantedFor(this), 0);
      pass = unit ? { ctrl: this, unit, n: unit, count: () => unit, inNew: false, stored: false, minWidth: undefined, used: false } : null;
      try {
        return refreshGridLayout.apply(this, args);
      } finally {
        pass = outer;
        safe(() => mark(this, unit));
      }
    };
    proto.getRichItemMinWidth = function (...args) {
      const width = getRichItemMinWidth.apply(this, args);
      if (pass && pass.ctrl === this) pass.minWidth = width;
      return width;
    };
    proto.calcElementsPerRow = function (...args) {
      if (pass && pass.ctrl === this && !pass.used && pass.minWidth !== undefined && args[0] === pass.minWidth) {
        pass.used = true;
        return pass.unit;
      }
      return calcElementsPerRow.apply(this, args);
    };
    if (typeof refreshGridLayoutNew === 'function') {
      proto.refreshGridLayoutNew = function (...args) {
        const mine = pass && pass.ctrl === this ? pass : null;
        if (mine) mine.inNew = safe(() => { shadow(this); return true; }, false);
        try {
          return refreshGridLayoutNew.apply(this, args);
        } finally {
          if (mine) mine.inNew = false;
        }
      };
    }
    gridPatched = true;
    document.documentElement.setAttribute(READY, '');
    return true;
  }

  function adoptGrid(el) {
    const ctrl = el && el.polymerController;
    if (!ctrl || typeof ctrl.refreshGridLayout !== 'function') return null;
    try {
      return patchGrid(ctrl) ? ctrl : null;
    } catch {
      return null;
    }
  }

  // ---- shelves ----
  //
  // A shelf inside a grid is a row of its own (videos, Shorts, posts) under a title. In the
  // newer layout it works out its own items per row from the same width as the grid. Video
  // shelves use the videos-per-row number as it is; other kinds derive theirs from it (more
  // Shorts than videos fit in a row).

  let shelfPatched = false;

  function flag(name) {
    try {
      const flags = window.ytcfg && window.ytcfg.get && window.ytcfg.get('EXPERIMENT_FLAGS');
      return !!(flags && flags[name]);
    } catch {
      return false;
    }
  }

  // YouTube's rule for turning videos per row into items per row, by kind of shelf.
  function itemsFor(sizing, unit) {
    switch (sizing) {
      case 'STANDARD': return unit;
      case 'COMPACT': return unit + 1;
      case 'EXTRA_COMPACT_2X': return unit * 2;
      case 'EXTRA_COMPACT':
        if (flag('web_responsive_current')) return unit === 1 ? 2 : unit % 2 === 0 ? (unit / 2) * 3 : unit + 2;
        return unit < 4 ? unit * 2 : Math.ceil((unit * 3) / 2);
      case 'MINI': return unit > 1 ? unit * 2 : 3;
      default: return 0;
    }
  }

  // The items per row for a shelf when the grid has `unit` videos per row. The rule above is
  // trusted only if it reproduces YouTube's own number for YouTube's own videos per row;
  // otherwise the shelf keeps YouTube's number.
  function shelfCount(shelf, grid, unit, youtubeCount) {
    const sizing = shelf.sizing || 'STANDARD';
    const youtubeUnit = natives.get(grid);
    if (youtubeUnit === undefined || itemsFor(sizing, youtubeUnit) !== youtubeCount) return youtubeCount;
    return itemsFor(sizing, unit) || youtubeCount;
  }

  function gridOf(shelf) {
    const el = shelf.hostElement && shelf.hostElement.closest(GRID);
    return (el && el.polymerController) || null;
  }

  function patchShelf(ctrl) {
    if (shelfPatched) return true;
    let proto = Object.getPrototypeOf(ctrl);
    while (proto && !Object.prototype.hasOwnProperty.call(proto, 'refreshGridLayoutNew')) proto = Object.getPrototypeOf(proto);
    if (!proto || typeof proto.refreshGridLayoutNew !== 'function') return false;
    const { refreshGridLayoutNew } = proto;

    // A shelf's pass can start in the middle of its grid's pass, so the outer one is put back after.
    proto.refreshGridLayoutNew = function (...args) {
      const outer = pass;
      safe(() => {
        const grid = gridOf(this);
        const unit = grid ? wantedFor(grid) : 0;
        if (!unit) return;
        shadow(this);
        pass = { ctrl: this, unit, n: unit, count: (youtubeCount) => shelfCount(this, grid, unit, youtubeCount), inNew: true, stored: false };
      });
      try {
        return refreshGridLayoutNew.apply(this, args);
      } finally {
        pass = outer;
      }
    };
    shelfPatched = true;
    return true;
  }

  function adoptShelf(el) {
    const ctrl = el && el.polymerController;
    if (!ctrl || typeof ctrl.refreshGridLayoutNew !== 'function') return null;
    try {
      return patchShelf(ctrl) ? ctrl : null;
    } catch {
      return null;
    }
  }

  // A shelf only recalculates when its width changes, so after a change of settings it has to be told.
  function relayoutShelves(gridEl) {
    for (const el of Array.from(gridEl.getElementsByTagName(SHELF))) {
      const shelf = adoptShelf(el);
      if (!shelf || !shelf.useResponsiveGrid) continue;
      try {
        shelf.refreshGridLayoutNew();
        if (typeof shelf.updateItemVisibility === 'function') shelf.updateItemVisibility();
      } catch {
        // leave this shelf as YouTube has it
      }
    }
  }

  // ---- keeping the page in line with the settings ----

  function relayout(el, grid) {
    try {
      grid.refreshGridLayout(true);
      if (typeof grid.updateRichItemGridPositions === 'function') grid.updateRichItemGridPositions();
    } catch {
      // YouTube changed something; the style rules from content.js still apply.
    }
    relayoutShelves(el);
  }

  // Bring one grid in line with the settings, if it is not already.
  function reconcile(el) {
    const grid = adoptGrid(el);
    if (!grid) return;
    const unit = wantedFor(grid);
    if (unit ? grid.elementsPerRow !== unit : el.hasAttribute(MARK) || el.hasAttribute(FALLBACK)) relayout(el, grid);
  }

  function reconcileAll() {
    for (const el of Array.from(document.getElementsByTagName(GRID))) reconcile(el);
  }

  // Get in before a component's first layout. YouTube builds each one in its element's
  // createElement(); the component exists right after that, and nothing has been laid out
  // yet. Once its methods are wrapped the helper is no longer needed and is taken out again.
  function hookClass(tag, adopt) {
    const cls = customElements.get(tag);
    const proto = cls && cls.prototype;
    if (!proto || !Object.prototype.hasOwnProperty.call(proto, 'createElement') || typeof proto.createElement !== 'function') return;
    const create = proto.createElement;
    const wrapper = function (...args) {
      try {
        return create.apply(this, args);
      } finally {
        if (adopt(this) && proto.createElement === wrapper) proto.createElement = create;
      }
    };
    proto.createElement = wrapper;
  }

  readSettings();
  document.addEventListener('ytc-settings', () => { readSettings(); reconcileAll(); });
  // YouTube changes pages without reloading; check the grids again after each change.
  document.addEventListener('yt-navigate-finish', reconcileAll);
  document.addEventListener('yt-page-data-updated', reconcileAll);
  customElements.whenDefined(GRID).then(() => {
    if (!gridPatched) hookClass(GRID, adoptGrid);
    reconcileAll();
  });
  customElements.whenDefined(SHELF).then(() => {
    if (!shelfPatched) hookClass(SHELF, adoptShelf);
    for (const el of Array.from(document.getElementsByTagName(SHELF))) adoptShelf(el);
  });
})();
