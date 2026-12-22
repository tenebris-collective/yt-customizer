// Looks into the pages of the Android app (GeckoView) from this computer.
// Speaks Firefox's remote debugging protocol (the one about:debugging uses) over adb, so the
// app must be a debug build and running on the phone or emulator. Needs Node 22+, no packages.
//
//   node tools/gv.mjs tabs                    list the app's open pages
//   node tools/gv.mjs eval "<js>"             run JS in the front page (the main page; see --tab)
//   node tools/gv.mjs evalfile <file>         the same, with the JS from a file
//   node tools/gv.mjs open <url> [--wait ms]  load an address in the front page
//   node tools/gv.mjs addons                  list the installed extensions
//   node tools/gv.mjs exteval "<js>"          run JS in our extension's background page, where
//                                             browser.storage works (to change settings in a test)
//   node tools/gv.mjs extevalfile <file>
//
// The JS is an expression; it may give a promise, which is waited for. Statements are fine too,
// then `return` the result: eval "const a = 1; return a + 1". The result is printed as JSON
// (a string as it is). An exception goes to stderr and the exit code is 1.
//
// Options:
//   --pkg <application id>   the app (default com.ytcustomizer.browsertest.dev, the test app)
//   --tab <part of url>      the page to use instead of the main page (e.g. an extension's page)
//   --addon <id>             exteval in this extension instead of ours
//   --serial <device>        adb device, when more than one is connected
//
// Example: node tools/gv.mjs exteval "browser.storage.local.get().then(s => Object.keys(s))"

import { spawnSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const OUR_EXTENSION = '{5b0e7c2a-9d14-4f63-8a1e-3c7b2f90d6a4}'; // gecko id, see android-test/app/build.gradle
const SOCKET_SUFFIX = '/firefox-debugger-socket';
const TIMEOUT_MS = 30000;

const argv = process.argv.slice(2);
const cmd = argv.shift();
const flags = { pkg: 'com.ytcustomizer.browsertest.dev' };
const args = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (['--pkg', '--tab', '--addon', '--serial', '--wait'].includes(a)) flags[a.slice(2)] = argv[++i];
  else args.push(a);
}

let forwardedPort = null; // the adb forward this run made; removed again at the end
// A page that is busy or gone sometimes never answers: nothing here may wait for ever.
setTimeout(() => fail('no answer from the app in time'), 75000 + Number(flags.wait || 0)).unref();

function fail(message) {
  removeForward();
  process.stderr.write(String(message).trimEnd() + '\n');
  process.exit(1);
}

function removeForward() {
  if (forwardedPort === null) return;
  const serial = flags.serial || process.env.ANDROID_SERIAL;
  spawnSync(adbPath(), [...(serial ? ['-s', serial] : []), 'forward', '--remove', `tcp:${forwardedPort}`]);
  forwardedPort = null;
}

// ---- adb ----

function adbPath() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
    || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
  const exe = path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
  return fs.existsSync(exe) ? exe : 'adb';
}

function adb(...a) {
  const serial = flags.serial || process.env.ANDROID_SERIAL;
  const r = spawnSync(adbPath(), [...(serial ? ['-s', serial] : []), ...a], { encoding: 'utf8' });
  if (r.error) fail(`adb: ${r.error.message}`);
  if (r.status !== 0) fail(`adb ${a.join(' ')}: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout;
}

// The app's debugger listens on an abstract unix socket named "<package>/firefox-debugger-socket".
function forward() {
  const want = `@${flags.pkg}${SOCKET_SUFFIX}`;
  const line = adb('shell', 'cat', '/proc/net/unix').split('\n').map((l) => l.trim()).find((l) => l.endsWith(want));
  if (!line) fail(`no debugger socket for ${flags.pkg}: is the app running, and is it a debug build?`);
  const port = Number(adb('forward', 'tcp:0', `localabstract:${want.slice(1)}`).trim());
  if (!port) fail('adb forward gave no port');
  forwardedPort = port;
  return port;
}

// ---- the protocol: packets are "<length>:<json>" ----

class Connection {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.pending = new Map(); // actor -> [resolve/reject waiting for its replies, in order]
    this.listeners = []; // functions that see every packet first; true = handled
    socket.on('data', (d) => this.onData(d));
    socket.on('error', (e) => this.failAll(e));
    socket.on('close', () => this.failAll(new Error('connection closed')));
  }

  onData(d) {
    this.buffer = Buffer.concat([this.buffer, d]);
    for (;;) {
      const colon = this.buffer.indexOf(':');
      if (colon < 0) return;
      const head = this.buffer.subarray(0, colon).toString();
      if (head.startsWith('bulk')) throw new Error('bulk packets are not supported');
      const len = Number(head);
      if (this.buffer.length < colon + 1 + len) return;
      const body = this.buffer.subarray(colon + 1, colon + 1 + len).toString('utf8');
      this.buffer = this.buffer.subarray(colon + 1 + len);
      this.onPacket(JSON.parse(body));
    }
  }

  onPacket(p) {
    for (const l of this.listeners) if (l(p)) return;
    // Events (a "type" field) are not replies; replies have no type or are errors.
    if (p.type && !p.error) return;
    const queue = this.pending.get(p.from);
    if (!queue || !queue.length) return;
    const { resolve, reject } = queue.shift();
    if (p.error) reject(new Error(`${p.error}: ${p.message || ''}`));
    else resolve(p);
  }

  failAll(e) {
    for (const queue of this.pending.values()) for (const w of queue.splice(0)) w.reject(e);
  }

  request(packet) {
    return new Promise((resolve, reject) => {
      if (!this.pending.has(packet.to)) this.pending.set(packet.to, []);
      this.pending.get(packet.to).push({ resolve, reject });
      const json = Buffer.from(JSON.stringify(packet), 'utf8');
      this.socket.write(`${json.length}:`);
      this.socket.write(json);
    });
  }
}

async function connect() {
  const port = forward();
  const socket = net.connect(port, '127.0.0.1');
  const conn = new Connection(socket);
  conn.port = port;
  // The server greets first, from the root actor. Android freezes an app that is not on
  // screen, and then no greeting comes.
  const timer = setTimeout(() => fail(`no answer from ${flags.pkg}: is the app on screen? (Android freezes apps in the background)`), 10000);
  await new Promise((resolve, reject) => {
    conn.listeners.push((p) => {
      if (p.from === 'root' && p.applicationType) {
        conn.listeners.shift();
        resolve();
        return true;
      }
      return false;
    });
    socket.on('error', reject);
  });
  clearTimeout(timer);
  return conn;
}

function close(conn) {
  conn.socket.destroy();
  removeForward();
}

// ---- pages and extensions ----

async function listTabs(conn) {
  return (await conn.request({ to: 'root', type: 'listTabs' })).tabs || [];
}

// The main page unless --tab names another: the first web page that is not an extension's.
async function frontTab(conn) {
  const tabs = await listTabs(conn);
  const pick = flags.tab
    ? tabs.find((t) => (t.url || '').includes(flags.tab))
    : tabs.find((t) => /^https?:/.test(t.url || '')) || tabs.find((t) => !(t.url || '').startsWith('moz-extension:')) || tabs[0];
  if (!pick) fail(flags.tab ? `no page with "${flags.tab}" in its address` : 'no page open');
  return pick;
}

async function consoleOfTab(conn, tab) {
  const r = await conn.request({ to: tab.actor, type: 'getTarget' });
  const form = r.frame || r.form || r;
  if (!form.consoleActor) fail('the page has no console actor');
  return form.consoleActor;
}

async function addons(conn) {
  return (await conn.request({ to: 'root', type: 'listAddons' })).addons || [];
}

// Extensions run in the app's main process (GeckoView does not give them a process of their
// own), and the debugger cannot attach to an extension's background page there directly.
// So exteval goes through the main process: it wakes the background page (it sleeps when
// idle), finds its window, and runs the JS in a sandbox on top of that window, which sees
// `browser` and everything else the background page has.
async function consoleOfMainProcess(conn) {
  const { processDescriptor } = await conn.request({ to: 'root', type: 'getProcess', id: 0 });
  const r = await conn.request({ to: processDescriptor.actor, type: 'getTarget' });
  const form = r.process || r.frame || r.form || r;
  if (!form.consoleActor) fail('the main process has no console actor');
  return form.consoleActor;
}

function inBackground(id, js) {
  return `(async () => {
  try {
    const policy = WebExtensionPolicy.getByID(${JSON.stringify(id)});
    if (!policy) throw new Error('extension ${id.replace(/[`$\\]/g, '')} is not installed or is switched off');
    if (policy.extension.wakeupBackground) await policy.extension.wakeupBackground();
    const { ExtensionPageChild } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPageChild.sys.mjs');
    const bg = [...ExtensionPageChild.extensionContexts.values()]
      .find((c) => c.viewType === 'background' && c.extension && c.extension.id === policy.id);
    if (!bg || !bg.contentWindow) throw new Error('the extension has no background page');
    const win = bg.contentWindow;
    const sandbox = Cu.Sandbox(win, { sandboxPrototype: win, wantXrays: false, sandboxName: 'gv.mjs' });
    try {
      return await Cu.evalInSandbox(${JSON.stringify(wrap(js, false))}, sandbox);
    } catch (e) {
      if (!(e instanceof SyntaxError) && !/SyntaxError/.test(String(e))) throw e;
      return await Cu.evalInSandbox(${JSON.stringify(wrap(js, true))}, sandbox);
    }
  } catch (e) {
    return JSON.stringify({ e: String(e && e.stack ? e + '\\n' + e.stack : e) });
  }
})()`;
}

// ---- evaluating ----

// Runs the JS as an expression, else as a function body; waits for a promise; gives JSON.
function wrap(js, asBody) {
  const inner = asBody ? `(async () => {\n${js}\n})()` : `(\n${js}\n)`;
  // The answer is wrapped, so that an error thrown later (in a promise) is not lost.
  return `(async () => { try { const v = await ${inner}; return JSON.stringify(v === undefined ? { u: 1 } : { v }); }`
    + ` catch (e) { return JSON.stringify({ e: String(e && e.stack ? e + '\\n' + e.stack : e) }); } })()`;
}

// js: the user's code; extension: run it in that extension's background page instead.
async function evaluate(conn, consoleActor, js, extension) {
  let r = await evaluateOnce(conn, consoleActor, extension ? inBackground(extension, js) : wrap(js, false));
  if (!extension && r.exception && /SyntaxError/.test(r.exceptionMessage || '')) r = await evaluateOnce(conn, consoleActor, wrap(js, true));
  if (r.exception !== undefined && r.exception !== null) {
    fail(r.exceptionMessage || JSON.stringify(r.exception));
  }
  const text = await readValue(conn, r.result);
  let box;
  try {
    box = JSON.parse(text);
  } catch {
    fail(`unexpected answer: ${JSON.stringify(text).slice(0, 300)}`);
  }
  if (box.e !== undefined) fail(box.e);
  return box.u ? undefined : box.v;
}

function evaluateOnce(conn, consoleActor, text) {
  return new Promise((resolve, reject) => {
    let id = null;
    const early = [];
    const timer = setTimeout(() => reject(new Error('no answer from the page in time')), TIMEOUT_MS);
    // The answer comes later as an "evaluationResult" event with the same resultID.
    const listener = (p) => {
      if (p.type !== 'evaluationResult' || p.from !== consoleActor) return false;
      if (id === null) {
        early.push(p);
        return true;
      }
      if (p.resultID !== id) return false;
      done(p);
      return true;
    };
    const done = (p) => {
      clearTimeout(timer);
      conn.listeners.splice(conn.listeners.indexOf(listener), 1);
      resolve(p);
    };
    conn.listeners.push(listener);
    // mapped.await: the server waits for the promise the code gives, as for "await" typed
    // into the browser's console.
    conn.request({ to: consoleActor, type: 'evaluateJSAsync', text, mapped: { await: true } })
      .then((reply) => {
        id = reply.resultID;
        const p = early.find((e) => e.resultID === id);
        if (p) done(p);
      }, (e) => {
        clearTimeout(timer);
        reject(e);
      });
  });
}

// A grip: a plain value, a special type, or a long string (over 10,000 characters) that is
// read in parts.
async function readValue(conn, grip) {
  if (grip === null || typeof grip !== 'object') return grip;
  if (grip.type === 'undefined') return undefined;
  if (grip.type === 'null') return null;
  if (grip.type === 'longString') {
    let text = '';
    const step = 500000;
    while (text.length < grip.length) {
      const r = await conn.request({ to: grip.actor, type: 'substring', start: text.length, end: Math.min(grip.length, text.length + step) });
      if (!r.substring) break;
      text += r.substring;
    }
    return text;
  }
  return grip;
}

function print(v) {
  if (v === undefined) console.log('undefined');
  else if (typeof v === 'string') console.log(v);
  else console.log(JSON.stringify(v, null, 2));
}

// ---- commands ----

async function main() {
  if (!cmd || cmd === 'help') {
    console.log('commands: tabs, eval, evalfile, open, addons, exteval, extevalfile (see the top of tools/gv.mjs)');
    return;
  }
  const conn = await connect();
  try {
    switch (cmd) {
      case 'tabs': {
        for (const t of await listTabs(conn)) console.log(`${t.url}\t${t.title || ''}`);
        break;
      }
      case 'eval':
      case 'evalfile': {
        if (!args[0]) fail(`${cmd} needs ${cmd === 'eval' ? 'some JS' : 'a file'}`);
        const js = cmd === 'eval' ? args[0] : fs.readFileSync(args[0], 'utf8');
        print(await evaluate(conn, await consoleOfTab(conn, await frontTab(conn)), js));
        break;
      }
      case 'open': {
        if (!args[0]) fail('open needs an address');
        const consoleActor = await consoleOfTab(conn, await frontTab(conn));
        // Later, so that the answer comes back before the page goes away.
        await evaluate(conn, consoleActor, `void setTimeout(() => location.assign(${JSON.stringify(args[0])}), 0)`);
        if (flags.wait) await new Promise((r) => setTimeout(r, Number(flags.wait)));
        break;
      }
      case 'addons': {
        for (const a of await addons(conn)) {
          console.log(`${a.id}\t${a.name}${a.isSystem ? '\t(system)' : ''}${a.url ? '\t' + a.url : ''}`);
        }
        break;
      }
      case 'exteval':
      case 'extevalfile': {
        if (!args[0]) fail(`${cmd} needs ${cmd === 'exteval' ? 'some JS' : 'a file'}`);
        const js = cmd === 'exteval' ? args[0] : fs.readFileSync(args[0], 'utf8');
        print(await evaluate(conn, await consoleOfMainProcess(conn), js, flags.addon || OUR_EXTENSION));
        break;
      }
      default:
        fail(`unknown command: ${cmd}`);
    }
  } finally {
    close(conn);
  }
}

main().catch((e) => fail(e && e.stack ? e.message : e));
