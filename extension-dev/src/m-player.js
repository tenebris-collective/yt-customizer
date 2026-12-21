// YouTube's mobile site (m.youtube.com): the player's defaults.
// Runs in the page's own world, like page-player.js on the desktop site.
//
// The settings that are about playing videos. Each one uses what YouTube's page and player
// offer themselves, the same things the user's own taps reach:
//  - speed and picture quality: the player's own functions;
//  - autoplay of the next video: a click on the player's own switch;
//  - no "Continue watching?" pause: the page's own clock of the user's last activity.
// While an ad is playing nothing is touched.
// (The desktop site's "theater" view and previews on hover do not exist on a phone.)
//
// Settings and lists arrive from m-content.js in the data-ytc-settings and data-ytc-lists
// attributes of <html>.
//
// Everything here depends on the inside of YouTube's mobile pages as they were in 2026-12.
// Each step checks that what it needs is there; where it is not, that step is left out.
(() => {
  'use strict';

  if (window.__ytcmPlayerScript) return;
  window.__ytcmPlayerScript = true;

  const root = document.documentElement;
  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  // The player's names for picture heights.
  const LEVELS = { 4320: 'highres', 2160: 'hd2160', 1440: 'hd1440', 1080: 'hd1080', 720: 'hd720', 480: 'large', 360: 'medium', 240: 'small', 144: 'tiny' };

  // The player element. The mobile site has one, outside <ytm-app>, and uses the same one
  // for video pages and for Shorts.
  const PLAYER = 'movie_player';
  // The address of a video page; Shorts are at /shorts/...
  const WATCH_PATH = '/watch';
  // The player's own autoplay switch (top row of its controls). It says whether it is on
  // in aria-pressed. YouTube draws it a moment after a video has started, sometimes draws
  // it anew, and for some videos does not draw it at all.
  const AUTOPLAY_SWITCH = 'player-autonav-toggle button[aria-pressed]';

  let wish = { speed: 0, perChannel: false, quality: 0, noAutoplay: false, noPause: false };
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
      noAutoplay: p.noAutoplay === true,
      noPause: p.noPause === true,
    };
  }

  function readLists() {
    const l = readJson('data-ytc-lists');
    speeds = l.speeds && typeof l.speeds === 'object' ? l.speeds : {};
  }

  // ---- the player ----

  const onWatchPage = () => location.pathname === WATCH_PATH;
  // The player while it shows a video page; not while it plays Shorts.
  const watchPlayer = (el) => (onWatchPage() && el && el.closest ? el.closest('#' + PLAYER) : null);
  const adPlaying = (player) => player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');

  // What has been done for the video that is playing; started anew for every video.
  //   speed     the kinds of event at which the start speed was set (see setSpeed)
  //   quality   done
  //   autoplay  null, the switch that was seen switched off, or THEIRS (see setAutoplay)
  //   clicks, clicked   how often and when the switch was clicked from here
  //   since     when the video was first seen        set   the speed last set from here
  const THEIRS = 'theirs';
  const fresh = (id, channel) => ({ id, channel, speed: {}, quality: false, autoplay: null, clicks: 0, clicked: 0, since: Date.now(), set: 0 });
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

  // Autoplay of the next video: a click on the player's own switch while it is on.
  // (YouTube remembers the click; on later videos the switch is off already.)
  // Called again and again while a video plays, because the switch comes late and YouTube
  // sometimes draws a new one. It stops for a video as soon as the user has switched
  // autoplay back on: then it is theirs.
  const CLICKS = 3; // at most so many clicks for one video, in case a click does nothing
  const CLICK_GAP = 1000; // and this long (ms) between two of them
  function setAutoplay() {
    if (!wish.noAutoplay || now.autoplay === THEIRS) return;
    const button = document.querySelector(AUTOPLAY_SWITCH);
    if (!button) return; // not drawn (yet)
    const isOn = button.getAttribute('aria-pressed') === 'true';
    if (now.autoplay === button) {
      // This very switch was off before. On now: the user did that.
      if (isOn) now.autoplay = THEIRS;
      return;
    }
    if (!isOn) {
      now.autoplay = button; // off already, or the click from here has worked
      return;
    }
    if (now.clicks >= CLICKS || Date.now() - now.clicked < CLICK_GAP) return;
    now.clicks++;
    now.clicked = Date.now();
    button.click();
  }

  function tend(player, at) {
    if (adPlaying(player)) return;
    const video = details(player);
    if (!video.id) return;
    if (video.id !== now.id) now = fresh(video.id, video.channel);
    try {
      setSpeed(player, video, at);
      setQuality(player);
      setAutoplay();
    } catch {
      // YouTube changed something; the video plays as YouTube has it.
    }
  }

  // Media events do not bubble, but they can be caught on their way down.
  for (const type of ['loadeddata', 'playing']) {
    document.addEventListener(type, (event) => {
      const player = watchPlayer(event.target);
      if (player) tend(player, type);
    }, true);
  }

  // While a video plays, the player reports the time a few times a second: the moments at
  // which the autoplay switch is looked at again. Nothing else is done then.
  document.addEventListener('timeupdate', (event) => {
    if (!wish.noAutoplay || now.autoplay === THEIRS) return;
    const player = watchPlayer(event.target);
    if (!player || adPlaying(player) || !now.id) return;
    try {
      if (details(player).id === now.id) setAutoplay();
    } catch {
      // YouTube changed something; autoplay stays as YouTube has it.
    }
  }, true);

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
    if (before.speed !== wish.speed || before.perChannel !== wish.perChannel) now.speed = {};
    if (before.quality !== wish.quality) now.quality = false;
    if (before.noAutoplay !== wish.noAutoplay) {
      now.autoplay = null;
      now.clicks = 0;
    }
    const player = document.getElementById(PLAYER);
    if (player && onWatchPage() && now.id) tend(player, 'settings');
  }

  // ---- no "Continue watching?" pause ----
  // YouTube pauses a video when its clock of the user's last activity (window._lact) is
  // old. While a video is playing, the clock is kept fresh.
  setInterval(() => {
    if (!wish.noPause || typeof window._lact !== 'number' || !onWatchPage()) return;
    const player = document.getElementById(PLAYER);
    try {
      if (player && !adPlaying(player) && typeof player.getPlayerState === 'function' && player.getPlayerState() === 1) window._lact = Date.now();
    } catch {
      // not this time
    }
  }, 30000);

  readSettings();
  readLists();
  document.addEventListener('ytc-settings', settingsChanged);
  document.addEventListener('ytc-lists', readLists);
})();
