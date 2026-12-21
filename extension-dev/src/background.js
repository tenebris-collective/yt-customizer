// Background script. For now it has one job, and it does that only in a copy loaded from
// a folder ("Load unpacked"), never in one installed from a store:
//
// Self-update. tools/publish.mjs writes a new stamp into dev-version.txt when a new
// version of the files is ready. Each time a YouTube page loads, content.js asks this
// script to check. If the stamp in the folder is no longer the one this copy was loaded
// with, the extension reloads itself (the browser then reads all its files again) and
// reloads the page that asked, so that page gets the new scripts too.
//
// A reload closes the settings popup, so it waits while the popup is open; the next page
// that loads asks again.
//
// It also keeps a short diary of what the self-update did (tools/devlog.mjs prints it), to
// look into a report like "the icon did nothing" after the fact.
'use strict';

const api = globalThis.browser ?? globalThis.chrome;

// A copy installed from the Chrome store has an update address in its manifest; a folder
// copy does not. A copy from Mozilla's store, or the one built into the Android app, has
// none either: the browser itself says whether this one was loaded from a folder by a
// developer ("development"). Where it cannot say, the manifest alone decides.
const UNPACKED = !('update_url' in api.runtime.getManifest());
let fromFolder = null;
function isFolderCopy() {
  if (!UNPACKED) return Promise.resolve(false);
  if (!fromFolder) {
    fromFolder = (async () => {
      try {
        return (await api.management.getSelf()).installType === 'development';
      } catch {
        return true;
      }
    })();
  }
  return fromFolder;
}
const STAMP_FILE = 'dev-version.txt';
const RELOAD_TAB = 'devReloadTab'; // in storage.local: the page to reload after a self-update
const DIARY = 'devLog'; // in storage.local: the last things the self-update did
const DIARY_LINES = 30;

async function stampInFolder() {
  try {
    const res = await fetch(api.runtime.getURL(STAMP_FILE), { cache: 'no-store' });
    return res.ok ? (await res.text()).trim() || null : null;
  } catch {
    return null;
  }
}

// The stamp this copy was loaded with. The browser empties storage.session whenever the
// extension is loaded or reloaded, so the first reading after that is the one.
async function stampLoaded() {
  const { devStamp } = await api.storage.session.get('devStamp');
  if (devStamp !== undefined) return devStamp;
  const now = await stampInFolder();
  if (now !== null) await api.storage.session.set({ devStamp: now });
  return now;
}

// One line into the diary, with the time. Lines are written one after the other, so that
// two written at the same moment do not lose each other.
let writing = Promise.resolve();
function note(what) {
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const line = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())} ${what}`;
  writing = writing.then(async () => {
    try {
      const { [DIARY]: lines = [] } = await api.storage.local.get(DIARY);
      await api.storage.local.set({ [DIARY]: [...lines, line].slice(-DIARY_LINES) });
    } catch {
      // a line that is not kept
    }
  });
  return writing;
}

async function popupIsOpen() {
  try {
    return (await api.runtime.getContexts({ contextTypes: ['POPUP'] })).length > 0;
  } catch {
    return false; // a browser that cannot tell
  }
}

let waitingNoted = null; // the stamp whose wait is already in the diary

async function check(tabId) {
  const loaded = await stampLoaded();
  const now = await stampInFolder();
  if (loaded === null || now === null || loaded === now) return;
  if (await popupIsOpen()) {
    if (waitingNoted !== now) await note(`update to ${now} waits: the popup is open`);
    waitingNoted = now;
    return;
  }
  if (tabId !== undefined) await api.storage.local.set({ [RELOAD_TAB]: tabId });
  await note(`update ${loaded} -> ${now}: reloading the extension`);
  api.runtime.reload();
}

// On YouTube's mobile site a button in the top bar opens the settings (m-watch.js puts it
// there); a page cannot open them itself, so it asks here.
//
// Firefox for Android opens a new tab for every runtime.openOptionsPage(), also when the
// settings are open in a tab already. So a settings tab that is open is brought to the
// front instead; only when there is none, or the browser cannot switch to it, is one opened.
const SETTINGS_PAGE = api.runtime.getURL('popup/popup.html');

async function settingsTab() {
  try {
    const open = await api.runtime.getContexts({ contextTypes: ['TAB'] });
    const is = (c) => c.tabId >= 0 && c.frameId === 0 && String(c.documentUrl || '').split(/[?#]/)[0] === SETTINGS_PAGE;
    return open.find(is) || null;
  } catch {
    return null; // a browser that cannot tell
  }
}

async function openSettings() {
  const tab = await settingsTab();
  if (tab) {
    try {
      await api.tabs.update(tab.tabId, { active: true });
      // On a PC the tab may sit in another window (a phone has no windows to pick).
      if (api.windows && tab.windowId >= 0) await api.windows.update(tab.windowId, { focused: true }).catch(() => {});
      return;
    } catch {
      // That tab is gone by now, or this browser cannot switch to it: open the page anew.
    }
  }
  await api.runtime.openOptionsPage().catch(() => {});
}

api.runtime.onMessage.addListener((message) => {
  if (message && message.type === 'ytc-open-settings') openSettings();
});

if (UNPACKED) {
  // (the listeners are set up at once, as the browser wants them; each asks first
  // whether this is a folder copy)
  api.runtime.onMessage.addListener((message, sender) => {
    if (!message || message.type !== 'ytc-dev-check') return;
    isFolderCopy().then((yes) => { if (yes) check(sender.tab ? sender.tab.id : undefined); });
  });

  // Runs right after every load and reload of the extension.
  api.runtime.onInstalled.addListener(async (details) => {
    if (!(await isFolderCopy())) return;
    await note(`loaded (${details.reason}), build ${await stampLoaded()}`);
    const { [RELOAD_TAB]: tabId } = await api.storage.local.get(RELOAD_TAB);
    if (tabId === undefined) return;
    await api.storage.local.remove(RELOAD_TAB);
    try {
      await api.tabs.reload(tabId);
      await note('reloaded the page that asked');
    } catch {
      await note('the page that asked was closed in the meantime');
    }
  });

  isFolderCopy().then((yes) => { if (yes) stampLoaded(); });
}
