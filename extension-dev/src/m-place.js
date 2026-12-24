// YouTube's mobile site (m.youtube.com): Back returns to the place where the page was left.
// Runs on the extension's side, before m-content.js; see the top of that file for YTCM.
//
// The mobile site moves from page to page without loading a new document, and it starts
// every page from the top - also a feed the user comes back to with Back after a video
// (measured 2026-12 in Firefox for Android without any extension: the site itself calls
// scrollTo(0, 0); the content of the feed is still all there). So the place is kept here:
//  - when the site starts to move to another page, the place of the page showing is noted;
//  - when Back or Forward has brought a page again, and the site has finished moving, the
//    page is put where it was - as soon as it is tall enough again, and only if the user
//    has not touched the screen in the meantime.
// The site brings a feed back with its first part only; what it had loaded further down
// is gone (measured: a channel's videos came back 3666 px tall after 6672). A place deeper
// than that is reached by going as far down as the page is, at which the site loads its
// next part by itself, as it does when the user scrolls there - and so on until the page
// is tall enough. Nothing is asked of YouTube from here.
// A page opened anew (a tap on "Home", a link) starts from the top, as before.
// Nothing here changes what a page shows. phone.keepPlace switches it off.
(() => {
  'use strict';

  const M = (globalThis.YTCM ??= {});
  M.css ??= [];
  M.status ??= {};
  M.onApply ??= [];

  const KEEP = 60; // places remembered, the oldest forgotten first
  const WAIT_MS = 4000; // how long the page may stay as tall as it is before the return is given up
  const MAX_MS = 20000; // how long a return may take in all
  const HOLD_MS = 600; // how long the place is defended once it is set (the site may scroll up once more)
  const places = new Map(); // address -> how far down the page was, px
  const here = () => location.pathname + location.search;

  let on = false;
  let showing = here(); // the address of the page that is on the screen
  let wentBack = false; // the move going on was started by Back or Forward
  let job = null; // the return to a place that is going on: { stop() }

  function stop() {
    if (job) job.stop();
    job = null;
  }

  function note() {
    const y = Math.round(window.scrollY);
    places.delete(showing);
    if (y > 0) places.set(showing, y);
    while (places.size > KEEP) places.delete(places.keys().next().value);
  }

  // Put the page at y. The page is not tall enough at first: its content comes back a
  // moment after the site says it has finished. Every change of the page's height is
  // seen before the browser draws it, so the page never shows at the top in between.
  function goTo(y, address) {
    stop();
    const started = performance.now();
    let setAt = 0;
    let frame = 0;
    let most = 0; // the most room the page has had
    let grewAt = started;
    const room = () => document.documentElement.scrollHeight - window.innerHeight;
    const tick = () => {
      if (here() !== address) return end();
      const now = performance.now();
      if (!setAt) {
        const space = room();
        if (space >= y) {
          window.scrollTo(0, y);
          setAt = now;
          return undefined;
        }
        if (space > most + 1) {
          most = space;
          grewAt = now;
        }
        if (now - grewAt > WAIT_MS || now - started > MAX_MS) return end(); // no more comes: as far as it went
        // As far down as the page is: there the site loads its next part.
        if (space > 0 && Math.abs(window.scrollY - space) > 2) window.scrollTo(0, space);
      } else if (now - setAt > HOLD_MS) {
        return end();
      } else if (Math.abs(window.scrollY - y) > 2 && room() >= y) {
        window.scrollTo(0, y); // the site put the page at the top once more
      }
      return undefined;
    };
    const sizes = new ResizeObserver(tick);
    const loop = () => { tick(); if (job === mine) frame = requestAnimationFrame(loop); };
    const touched = () => end();
    const mine = {
      stop() {
        sizes.disconnect();
        cancelAnimationFrame(frame);
        for (const type of ['touchstart', 'wheel', 'keydown', 'mousedown']) window.removeEventListener(type, touched, true);
      },
    };
    function end() {
      if (job === mine) stop();
    }
    job = mine;
    for (const type of ['touchstart', 'wheel', 'keydown', 'mousedown']) window.addEventListener(type, touched, { capture: true, passive: true });
    sizes.observe(document.documentElement);
    if (document.body) sizes.observe(document.body);
    loop();
  }

  window.addEventListener('popstate', () => { wentBack = true; }, true);
  // m-video.js: that Back only closed a panel on the page.
  window.addEventListener('ytc-back-kept', () => { wentBack = false; }, true);

  // The site starts to move. With a tap on a link the address is still the old one and
  // the page still stands where it was; after Back the address is the new one already,
  // which is why the address of the page showing is kept here.
  window.addEventListener('state-navigatestart', () => {
    stop();
    if (on) note();
  }, true);

  window.addEventListener('state-navigateend', () => {
    const back = wentBack;
    wentBack = false;
    showing = here();
    if (!on || !back) return;
    const y = places.get(showing);
    if (y > 0) goTo(y, showing);
  }, true);

  M.onApply.push((settings) => {
    on = settings.phone.keepPlace !== false;
    if (!on) {
      stop();
      places.clear();
    }
  });
})();
