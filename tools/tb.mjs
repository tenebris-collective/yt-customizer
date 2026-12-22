// Test browser helper.
// Drives a separate Brave instance (its own data folder in .test-browser, none of the
// user's profiles) over the DevTools protocol, with the extension folder loaded into it.
//
//   node tools/tb.mjs start [--show]        start it (hidden unless --show)
//   node tools/tb.mjs stop                  close it
//   node tools/tb.mjs restart [--show]      stop + start (this reloads the extension)
//   node tools/tb.mjs tabs                  list open tabs
//   node tools/tb.mjs open <url> [--new] [--wait ms] [--init js]
//                                           go to a page (in a new tab with --new); --init runs
//                                           JS in the page before anything else
//   node tools/tb.mjs eval <js> [--ext]     run JS in the page (--ext: in the extension's content-script world)
//   node tools/tb.mjs evalfile <file> [--ext]
//   node tools/tb.mjs shot <file.png>       screenshot
//   node tools/tb.mjs front                 bring a tab to the front (background tabs do not draw)
//   node tools/tb.mjs close                 close a tab
//   node tools/tb.mjs size <width> <height> set the window size
//   node tools/tb.mjs hover <x> <y>         move the mouse pointer there
//   node tools/tb.mjs click <css selector>  a real click on the first element that matches (the
//                                           extension's own buttons on YouTube answer only those)
// Any command that works on a tab takes --tab <part of its url>.
// Add --guest to any command to use the second, signed-out test browser (see below);
// --guest2 and --guest3 are two more signed-out ones, so that several jobs can test side by side.
// `start --phone` starts the browser the size of a phone and under the name of Firefox for
// Android, so that YouTube gives it its mobile site (m.youtube.com). For signed-out browsers only.

import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LINUX = process.platform === 'linux'; // the home server runs the signed-out checks
const BRAVE = process.env.BRAVE_EXE || (LINUX ? '/opt/brave.com/brave/brave' : 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe');

const argv = process.argv.slice(2);
const cmd = argv.shift();
const flags = {};
const args = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--tab') flags.tab = argv[++i];
  else if (a === '--wait') flags.wait = Number(argv[++i]);
  else if (a === '--init') flags.init = argv[++i];
  else if (a.startsWith('--')) flags[a.slice(2)] = true;
  else args.push(a);
}

// Two copies of the extension:
//   extension-dev\  the working copy: all edits go here, and the test browsers load it;
//   extension\      the published copy, which the user's own browser has loaded. Only
//                   tools/publish.mjs writes to it. `start --published` loads this one,
//                   to check what the user gets.
// (The two folders give the extension two different ids.)
//   dist\chromium\  the package for the stores, unpacked (made by `node tools/package.mjs
//                   --unpacked`). `start --packaged` loads this one. Signed-out browsers only.
if (flags.packaged && !(flags.guest || flags.guest2 || flags.guest3) && cmd === 'start') throw new Error('--packaged is for the signed-out test browsers (--guest...)');
const EXT = path.join(ROOT, flags.packaged ? path.join('dist', 'chromium') : flags.published ? 'extension' : 'extension-dev');

// Two test browsers, each with its own data folder and port:
//   the main one (.test-browser), where the user signed in to YouTube themselves, and
//   --guest (.test-browser-guest), signed out: for anything that plays a video, which in
//   the main one would land in the user's watch history.
const GUEST = flags.guest3 ? 3 : flags.guest2 ? 2 : flags.guest ? 1 : 0;
const PORT = Number(process.env.TB_PORT || 9333 + GUEST);
const DATA = path.join(ROOT, ['.test-browser', '.test-browser-guest', '.test-browser-guest2', '.test-browser-guest3'][GUEST]);
const PHONE_UA = 'Mozilla/5.0 (Android 16; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0';
const BASE = `http://127.0.0.1:${PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function http(p, method = 'GET') {
  const r = await fetch(BASE + p, { method });
  return r.json();
}

async function alive() {
  try { await http('/json/version'); return true; } catch { return false; }
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const listeners = [];
    ws.onopen = () => resolve({
      send(method, params = {}) {
        const i = ++id;
        ws.send(JSON.stringify({ id: i, method, params }));
        return new Promise((res, rej) => pending.set(i, { res, rej, method }));
      },
      on(fn) { listeners.push(fn); },
      close() { ws.close(); },
    });
    ws.onerror = () => reject(new Error('could not connect to ' + wsUrl));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) p.rej(new Error(p.method + ': ' + m.error.message));
        else p.res(m.result);
      } else {
        for (const fn of listeners) fn(m);
      }
    };
  });
}

async function pickTab() {
  const list = (await http('/json/list')).filter((t) => t.type === 'page');
  if (!list.length) throw new Error('no tabs open');
  if (flags.tab) {
    const t = list.find((x) => x.url.includes(flags.tab));
    if (!t) throw new Error('no tab matching "' + flags.tab + '"; open: ' + list.map((x) => x.url).join(', '));
    return t;
  }
  return list.find((x) => !x.url.startsWith('chrome-extension://')) || list[0];
}

async function start() {
  if (await alive()) { console.log('already running'); return; }
  const a = [
    `--user-data-dir=${DATA}`,
    `--remote-debugging-port=${PORT}`,
    '--no-first-run',
    '--no-default-browser-check',
    `--window-size=${flags.phone ? '412,915' : '1920,1080'}`,
    '--mute-audio', // a test browser must never be heard
  ];
  if (fs.existsSync(path.join(EXT, 'manifest.json'))) a.push(`--load-extension=${EXT}`);
  if (flags.phone && !GUEST) throw new Error('--phone is for the signed-out test browsers only');
  if (!flags.show) a.push('--headless=new');
  if (flags.phone) {
    a.push(`--user-agent=${PHONE_UA}`);
  } else if (!flags.show) {
    // A hidden browser calls itself "HeadlessChrome"; give it the normal name so sites treat it normally.
    // (Windows keeps the version as a folder name; on Linux the browser prints it.)
    const ver = LINUX
      ? (String(spawnSync(BRAVE, ['--version'], { encoding: 'utf8', timeout: 15000 }).stdout).match(/\d+\.\d+\.\d+\.\d+/) || [])[0]
      : fs.readdirSync(path.dirname(BRAVE)).find((n) => /^\d+\.\d+\.\d+\.\d+$/.test(n));
    const major = ver ? ver.split('.')[0] : '159';
    const system = LINUX ? 'X11; Linux x86_64' : 'Windows NT 10.0; Win64; x64';
    a.push(`--user-agent=Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`);
  }
  a.push('about:blank');
  spawn(BRAVE, a, { detached: true, stdio: 'ignore' }).unref();
  // On a busy machine the browser can need well over 15 seconds before it answers.
  for (let i = 0; i < 180; i++) {
    if (await alive()) { console.log('started' + (flags.show ? ' (visible)' : ' (hidden)')); return; }
    await sleep(250);
  }
  throw new Error('test browser did not start');
}

async function stop() {
  if (!(await alive())) { console.log('not running'); return; }
  const v = await http('/json/version');
  const c = await connect(v.webSocketDebuggerUrl);
  try { await c.send('Browser.close'); } catch { /* closing drops the socket */ }
  for (let i = 0; i < 60; i++) {
    if (!(await alive())) break;
    await sleep(250);
  }
  if (await alive()) throw new Error('test browser did not stop');
  // The browser keeps a file named "lockfile" in its data folder until it has really gone.
  // A new one started before that gives up at once, so wait for it (half a minute at most).
  // (On Linux it is a link named "SingletonLock" that points at nothing, hence lstat.)
  const lock = path.join(DATA, LINUX ? 'SingletonLock' : 'lockfile');
  const locked = () => { try { fs.lstatSync(lock); return true; } catch { return false; } };
  for (let i = 0; i < 120 && locked(); i++) await sleep(250);
  console.log('stopped');
}

async function evaluate(expression) {
  const t = await pickTab();
  const c = await connect(t.webSocketDebuggerUrl);
  try {
    const params = { expression, awaitPromise: true, returnByValue: true, userGesture: true };
    if (flags.ext) {
      const contexts = [];
      c.on((m) => { if (m.method === 'Runtime.executionContextCreated') contexts.push(m.params.context); });
      await c.send('Runtime.enable');
      await sleep(150);
      const ctx = contexts.find((x) => x.auxData && x.auxData.type === 'isolated' && String(x.origin).startsWith('chrome-extension://'));
      if (!ctx) throw new Error('the extension has no content script running in this tab');
      params.contextId = ctx.id;
    }
    const r = await c.send('Runtime.evaluate', params);
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('page error: ' + ((d.exception && d.exception.description) || d.text));
    }
    return r.result.value;
  } finally {
    c.close();
  }
}

async function main() {
  switch (cmd) {
    case 'start': await start(); break;
    case 'stop': await stop(); break;
    case 'restart': await stop(); await start(); break;
    case 'tabs': {
      const list = (await http('/json/list')).filter((t) => t.type === 'page');
      for (const t of list) console.log(t.url);
      break;
    }
    case 'open': {
      const url = args[0];
      if (flags.new) {
        await http('/json/new?' + encodeURI(url), 'PUT');
      } else {
        const t = await pickTab();
        const c = await connect(t.webSocketDebuggerUrl);
        const loaded = new Promise((res) => c.on((m) => { if (m.method === 'Page.loadEventFired') res(); }));
        // --errors: report uncaught errors and error-level console messages seen while the page loads
        const errors = [];
        if (flags.errors) {
          c.on((m) => {
            if (m.method === 'Runtime.exceptionThrown') {
              const d = m.params.exceptionDetails;
              errors.push('EXCEPTION ' + ((d.exception && d.exception.description) || d.text).split('\n').slice(0, 3).join(' | ') + ' @ ' + (d.url || ''));
            }
            if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
              const frame = m.params.stackTrace && m.params.stackTrace.callFrames[0];
              errors.push('console.error ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200) + ' @ ' + (frame ? frame.url : ''));
            }
          });
          await c.send('Runtime.enable');
        }
        await c.send('Page.enable');
        // --init <js>: run this in the new page before anything else (for simulating failures)
        if (flags.init) await c.send('Page.addScriptToEvaluateOnNewDocument', { source: flags.init });
        await c.send('Page.navigate', { url });
        await Promise.race([loaded, sleep(20000)]);
        if (flags.errors) {
          await sleep(flags.wait || 0);
          flags.wait = 0;
          const ours = errors.filter((e) => e.includes('chrome-extension://'));
          console.log(`errors while loading: ${errors.length} in all, ${ours.length} from the extension`);
          for (const e of ours) console.log('  ' + e);
        }
        c.close();
      }
      await sleep(flags.wait || 0);
      console.log('opened ' + url);
      break;
    }
    case 'eval':
    case 'evalfile': {
      const src = cmd === 'eval' ? args[0] : fs.readFileSync(args[0], 'utf8');
      const v = await evaluate(src);
      console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
      break;
    }
    case 'shot': {
      const t = await pickTab();
      const c = await connect(t.webSocketDebuggerUrl);
      const r = await c.send('Page.captureScreenshot', { format: 'png' });
      c.close();
      fs.writeFileSync(args[0], Buffer.from(r.data, 'base64'));
      console.log('saved ' + args[0]);
      break;
    }
    case 'hover': {
      // Move the mouse pointer to a point of the page (it stays there until moved again).
      const t = await pickTab();
      const c = await connect(t.webSocketDebuggerUrl);
      const x = Number(args[0]);
      const y = Number(args[1]);
      for (const d of [12, 6, 0]) await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - d, y: y - d });
      c.close();
      console.log(`pointer at ${x},${y}`);
      break;
    }
    case 'click': {
      // A real click (one the page sees as the user's own) on the middle of the first
      // element that matches a CSS selector. Buttons of the extension answer only those.
      const t = await pickTab();
      const c = await connect(t.webSocketDebuggerUrl);
      const found = await c.send('Runtime.evaluate', {
        expression: `(() => { const el = document.querySelector(${JSON.stringify(args[0])}); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`,
        returnByValue: true,
      });
      const at = found.result && found.result.value ? JSON.parse(found.result.value) : null;
      if (!at) {
        c.close();
        throw new Error('no element matches ' + args[0]);
      }
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
      await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      c.close();
      console.log(`clicked ${args[0]} at ${Math.round(at.x)},${Math.round(at.y)}`);
      break;
    }
    case 'front': {
      // A tab in the background does not draw; bring the one being tested to the front.
      const t = await pickTab();
      const c = await connect(t.webSocketDebuggerUrl);
      await c.send('Page.bringToFront');
      c.close();
      console.log('front: ' + t.url);
      break;
    }
    case 'close': {
      // The browser answers this one in plain words, not JSON.
      const t = await pickTab();
      await fetch(BASE + '/json/close/' + t.id);
      console.log('closed ' + t.url);
      break;
    }
    case 'tidy': {
      // Close every tab but one (the browser brings old tabs back each time it starts).
      const keep = await pickTab();
      const list = (await http('/json/list')).filter((t) => t.type === 'page' && t.id !== keep.id);
      for (const t of list) await fetch(BASE + '/json/close/' + t.id);
      console.log('kept ' + keep.url + ', closed ' + list.length);
      break;
    }
    case 'size': {
      const t = await pickTab();
      const c = await connect(t.webSocketDebuggerUrl);
      const w = await c.send('Browser.getWindowForTarget');
      await c.send('Browser.setWindowBounds', { windowId: w.windowId, bounds: { width: Number(args[0]), height: Number(args[1]) } });
      await sleep(500);
      c.close();
      console.log('size ' + args[0] + 'x' + args[1]);
      break;
    }
    default:
      console.log('commands: start, stop, restart, tabs, open, eval, evalfile, shot, front, close, tidy, size');
      process.exitCode = 1;
  }
}

main().catch((e) => { console.error(String(e.message || e)); process.exitCode = 1; });
