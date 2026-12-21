// Page script (runs inside YouTube's own JavaScript world).
//
// The settings that are about playing videos. Each one uses what YouTube's page and player
// offer themselves, the same things the user's own clicks reach:
//  - previews on hover: YouTube's own "Video previews" setting (Settings > Playback and
//    performance), switched by the same command its settings page sends;
//  - speed and picture quality: the player's own functions;
//  - theater mode and autoplay of the next video: a click on the player's own buttons;
//  - no "Continue watching?" pause: the page's own clock of the user's last activity.
// While an ad is playing nothing is touched.
//
// Settings and lists arrive from content.js in the data-ytc-settings and data-ytc-lists
// attributes of <html>.
//
// Everything here depends on the inside of YouTube's pages as they were in 2026-12. Each
// step checks that what it needs is there; where it is not, that step is left out.
(() => {
  'use strict';

  if (window.__ytcPlayerScript) return;
  window.__ytcPlayerScript = true;

  const root = document.documentElement;
  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  // The player's names for picture heights.
  const LEVELS = { 4320: 'highres', 2160: 'hd2160', 1440: 'hd1440', 1080: 'hd1080', 720: 'hd720', 480: 'large', 360: 'medium', 240: 'small', 144: 'tiny' };

  let wish = { speed: 0, perChannel: false, quality: 0, theater: false, noAutoplay: false, noPause: false };
  let previews = null; // true, false, or null for "as YouTube has it"
  let speeds = {}; // channel id -> speed

  function readJson(name) {
    try {
      const raw = root.getAttribute(name);
      return (raw && JSON.parse(raw)) || {};
    } catch {
      return {};
    }
  }

  function readSettings() {
    const s = readJson('data-ytc-settings');
    const p = s.player && typeof s.player === 'object' ? s.player : {};
    wish = {
      speed: SPEEDS.includes(p.speed) ? p.speed : 0,
      perChannel: p.perChannel === true,
      quality: LEVELS[p.quality] ? p.quality : 0,
      theater: p.theater === true,
      noAutoplay: p.noAutoplay === true,
      noPause: p.noPause === true,
    };
    previews = typeof s.previews === 'boolean' ? s.previews : null;
  }

  function readLists() {
    const l = readJson('data-ytc-lists');
    speeds = l.speeds && typeof l.speeds === 'object' ? l.speeds : {};
  }

  // ---- previews on hover ----
  // YouTube keeps its "Video previews" setting in its PREF cookie, as flag number 186
  // (set means previews are off). Flags are stored 31 to a field: f1, f2, ...
  const PREVIEWS_OFF = 186;

  function flag(n) {
    const pref = /(?:^|; )PREF=([^;]*)/.exec(document.cookie);
    const field = pref && new RegExp(`(?:^|&)f${Math.floor(n / 31) + 1}=([0-9a-fA-F]+)`).exec(pref[1]);
    return field ? ((parseInt(field[1], 16) >>> (n % 31)) & 1) === 1 : false;
  }

  // The page reads the setting once, when it loads.
  const offAtLoad = flag(PREVIEWS_OFF);

  function notePreviews() {
    const text = JSON.stringify({ off: flag(PREVIEWS_OFF), offAtLoad });
    if (root.getAttribute('data-ytc-previews') !== text) root.setAttribute('data-ytc-previews', text);
  }

  // The command YouTube's own settings page sends when its switch is clicked. It only
  // writes the cookie; nothing is sent anywhere.
  function setPreviews(on) {
    const app = document.querySelector('ytd-app');
    if (!app || typeof app.handleCommandWithCommandHandler !== 'function') return false;
    try {
      app.handleCommandWithCommandHandler({
        commandMetadata: { webCommandMetadata: { sendPost: true } },
        signalServiceEndpoint: { signal: 'CLIENT_SIGNAL', actions: [{ setCookieCommand: { flagNum: PREVIEWS_OFF, value: !on } }] },
      });
    } catch {
      return false;
    }
    return flag(PREVIEWS_OFF) === !on;
  }

  let previewTries = 0;
  function applyPreviews() {
    if (previews !== null && flag(PREVIEWS_OFF) === previews) {
      // YouTube's page may not be up yet; try again a few times.
      if (!setPreviews(previews) && previewTries++ < 20) setTimeout(applyPreviews, 500);
    }
    notePreviews();
  }

  // ---- the player ----

  // The player of a video page; not the small one of a preview, nor the Shorts player.
  const watchPlayer = (el) => (el && el.closest ? el.closest('#movie_player') : null);
  const adPlaying = (player) => player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
  const showing = (el) => !!el && el.getClientRects().length > 0;

  // What has been done for the video that is playing; started anew for every video.
  //   speed     the kinds of event at which the start speed was set (see setSpeed)
  //   quality, theater, autoplay   done
  //   since     when the video was first seen        set   the speed last set from here
  const fresh = (id, channel) => ({ id, channel, speed: {}, quality: false, theater: false, autoplay: false, since: Date.now(), set: 0 });
  let now = fresh('', '');

  function details(player) {
    try {
      const data = player.getVideoData();
      const response = player.getPlayerResponse();
      return {
        id: (data && data.video_id) || '',
        live: !!(data && data.isLive),
        channel: (response && response.videoDetails && response.videoDetails.channelId) || '',
      };
    } catch {
      return { id: '', live: false, channel: '' };
    }
  }

  // The speed a video of this channel starts with: the one kept for the channel, or the
  // one set for all videos. 0: leave it to YouTube.
  // (With a speed kept per channel, a channel that has none starts at the speed for all
  // videos, or at normal speed where that is left to YouTube: YouTube itself would go on
  // with the speed of the video before, which was another channel's.)
  const startSpeed = (channel) => {
    if (!wish.perChannel) return wish.speed;
    return SPEEDS.includes(speeds[channel]) ? speeds[channel] : wish.speed || 1;
  };

  // Set when the video has loaded and once more when it starts to play: in between,
  // YouTube puts back the speed of the video before.
  function setSpeed(player, video, at) {
    if (now.speed[at] || video.live) return;
    now.speed[at] = true;
    const speed = startSpeed(video.channel);
    if (!speed || typeof player.setPlaybackRate !== 'function') return;
    if (player.getPlaybackRate() !== speed) {
      now.set = speed;
      player.setPlaybackRate(speed);
    }
  }

  // The chosen height where the video has it, else the best one below it, else the lowest.
  function setQuality(player) {
    if (now.quality || !wish.quality || typeof player.setPlaybackQualityRange !== 'function') return;
    const have = player.getAvailableQualityLevels().filter((level) => level !== 'auto');
    if (!have.length) return; // not known yet; the next event tries again
    now.quality = true;
    const heights = Object.keys(LEVELS).map(Number).sort((a, b) => b - a);
    const fits = heights.find((h) => h <= wish.quality && have.includes(LEVELS[h]));
    const level = fits ? LEVELS[fits] : have[have.length - 1];
    if (player.getPlaybackQuality() !== level) player.setPlaybackQualityRange(level, level);
  }

  // Theater mode: a click on the player's own button, once per video, so that the user
  // can still leave it. (YouTube remembers the click; later pages open wide by themselves.)
  function setTheater() {
    if (now.theater || !wish.theater) return;
    const page = document.querySelector('ytd-watch-flexy');
    const button = document.querySelector('#movie_player .ytp-size-button');
    if (!page || !showing(button)) return; // a narrow window has no theater mode
    now.theater = true;
    if (!page.hasAttribute('theater') && !page.hasAttribute('fullscreen')) button.click();
  }

  // Autoplay of the next video: a click on the player's own switch where it is on.
  function setAutoplay() {
    if (now.autoplay || !wish.noAutoplay) return;
    const state = document.querySelector('#movie_player .ytp-autonav-toggle-button');
    const button = state && (state.closest('button') || state);
    if (!showing(button)) return; // a playlist has no such switch
    now.autoplay = true;
    if (state.getAttribute('aria-checked') === 'true') button.click();
  }

  function tend(player, at) {
    if (adPlaying(player)) return;
    const video = details(player);
    if (!video.id) return;
    if (video.id !== now.id) now = fresh(video.id, video.channel);
    try {
      setSpeed(player, video, at);
      setQuality(player);
      setTheater();
      setAutoplay();
    } catch {
      // YouTube changed something; the video plays as YouTube has it.
    }
    tendLater(player, 20);
  }

  // The player's own buttons can come after the video's first events (seen in Firefox,
  // on a video page opened directly): theater mode and autoplay, where still open, are
  // tried again for some seconds. Never while an ad plays, and only for the same video.
  let later = 0;
  function tendLater(player, tries) {
    clearTimeout(later);
    if (tries <= 0 || ((!wish.theater || now.theater) && (!wish.noAutoplay || now.autoplay))) return;
    later = setTimeout(() => {
      if (!player.isConnected) return;
      if (!adPlaying(player) && details(player).id === now.id) {
        try {
          setTheater();
          setAutoplay();
        } catch {
          return;
        }
      }
      tendLater(player, tries - 1);
    }, 500);
  }

  // Media events do not bubble, but they can be caught on their way down.
  for (const type of ['loadeddata', 'playing']) {
    document.addEventListener(type, (event) => {
      const player = watchPlayer(event.target);
      if (player) tend(player, type);
    }, true);
  }

  // A speed the user picks while watching is kept for the channel. A change counts as the
  // user's when it is not the one made here and the video has been going for a moment
  // (YouTube itself sets the speed while a video starts).
  document.addEventListener('ratechange', (event) => {
    const player = watchPlayer(event.target);
    if (!player || !wish.perChannel || adPlaying(player) || typeof player.getPlaybackRate !== 'function') return;
    const video = details(player);
    if (!video.channel || video.live || video.id !== now.id) return;
    const speed = player.getPlaybackRate();
    if (speed === now.set || Date.now() - now.since < 1500 || !SPEEDS.includes(speed)) {
      now.set = 0;
      return;
    }
    const usual = wish.speed || 1;
    if ((speeds[video.channel] || usual) === speed) return;
    document.dispatchEvent(new CustomEvent('ytc-speed', { detail: JSON.stringify({ id: video.channel, speed: speed === usual ? 0 : speed }) }));
  }, true);

  // The settings changed while a video is playing: do what is new for it now, and leave
  // alone what did not change (a speed the user picked for this video stays).
  function settingsChanged() {
    const before = wish;
    readSettings();
    previewTries = 0;
    applyPreviews();
    if (before.speed !== wish.speed || before.perChannel !== wish.perChannel) now.speed = {};
    if (before.quality !== wish.quality) now.quality = false;
    if (before.theater !== wish.theater) now.theater = false;
    if (before.noAutoplay !== wish.noAutoplay) now.autoplay = false;
    const player = document.getElementById('movie_player');
    if (player && location.pathname === '/watch' && now.id) tend(player, 'settings');
  }

  // ---- no "Continue watching?" pause ----
  // YouTube pauses a video when its clock of the user's last activity (window._lact) is
  // old. While a video is playing, the clock is kept fresh.
  setInterval(() => {
    if (!wish.noPause || typeof window._lact !== 'number') return;
    const player = document.getElementById('movie_player');
    try {
      if (player && typeof player.getPlayerState === 'function' && player.getPlayerState() === 1) window._lact = Date.now();
    } catch {
      // not this time
    }
  }, 30000);

  readSettings();
  readLists();
  document.addEventListener('ytc-settings', settingsChanged);
  document.addEventListener('ytc-lists', readLists);
  document.addEventListener('yt-navigate-finish', notePreviews);
  notePreviews();
})();
