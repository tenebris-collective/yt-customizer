// Firefox test browser helper (desktop Firefox, driven over Marionette).
// Uses the installed Firefox program only, always with its own profile folder
// (.test-firefox\ in the project), never any of the user's Firefox profiles. Hidden
// (headless) and muted. Needs Node 22+, no packages.
//
//   node tools/ff.mjs start [--published] [--zip]
//                                  start Firefox and load the Firefox package of the extension as a
//                                  temporary add-on (made first with tools/package.mjs --unpacked;
//                                  --zip loads dist\...-firefox.zip instead of the folder)
//   node tools/ff.mjs stop          quit it (and stop what is left of it, by process id)
//   node tools/ff.mjs open <url> [--wait ms] [--new]
//                                  load a page in the main tab (--new: in a new tab; reach it
//                                  later with --tab)
//   node tools/ff.mjs eval "<js>"   run JS in the main tab's page (it sees the page's own
//                                  objects, as the page scripts do)
//   node tools/ff.mjs evalfile <file>
//   node tools/ff.mjs exteval "<js>"  run JS in an extension page (popup.html in a tab of its
//                                  own), where browser.storage and YTC exist
//   node tools/ff.mjs extevalfile <file>
//   node tools/ff.mjs chrome "<js>" run JS with the browser's own rights (Services, gBrowser, ...)
//   node tools/ff.mjs errors [--all] messages in the browser console from the extension
//                                  (--all: every error and warning)
//   node tools/ff.mjs tabs          list the open tabs
//   node tools/ff.mjs shot <file.png>  picture of the main tab
//   node tools/ff.mjs info          the extension's id and moz-extension:// address
//
// The main tab is the first tab; any command that works on a tab takes --tab <part of its
// url> to use another one.
// The JS is an expression and may give a promise, which is waited for; statements work too,
// then `return` the result. The result is printed as JSON (a string as it is).

import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIREFOX = process.env.FIREFOX_EXE || 'C:\\Program Files\\Mozilla Firefox\\firefox.exe';
const PROFILE = path.join(ROOT, '.test-firefox');
const STATE = path.join(PROFILE, 'ytc-ff-state.json'); // what start found out; Firefox ignores this file
const PORT = 2838; // Marionette's port for this profile (Firefox's usual 2828 is left alone)
const ADDON_ID = '{5b0e7c2a-9d14-4f63-8a1e-3c7b2f90d6a4}'; // gecko id, see tools/package.mjs
const TIMEOUT_MS = 60000;

// Settings of this test profile only (user.js is read at every start).
const PREFS = {
  'marionette.port': PORT,
  'media.volume_scale': '0.0', // muted
  'media.autoplay.default': 0,
  'browser.shell.checkDefaultBrowser': false, // never ask to be the default browser
  'app.update.disabledForTesting': true, // this test run never looks for or downloads updates
  'browser.startup.page': 0,
  'browser.startup.homepage_override.mstone': 'ignore',
  'browser.aboutwelcome.enabled': false,
  'datareporting.policy.dataSubmissionEnabled': false,
  'toolkit.telemetry.reportingpolicy.firstRun': false,
  'extensions.update.enabled': false,
  'browser.tabs.warnOnClose': false,
  'devtools.console.stdout.content': false,
};

const argv = process.argv.slice(2);
const cmd = argv.shift();
const flags = {};
const args = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--wait') flags.wait = Number(argv[++i]);
  else if (a === '--tab') flags.tab = argv[++i];
  else if (a.startsWith('--')) flags[a.slice(2)] = true;
  else args.push(a);
}

function fail(message) {
  process.stderr.write(String(message).trimEnd() + '\n');
  process.exit(1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return null; } };
const writeState = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 2));

// ---- Marionette: "length:json" messages over TCP ----

class Marionette {
  static connect(port) {
    return new Promise((resolve, reject) => {
      const sock = net.connect(port, '127.0.0.1');
      const m = new Marionette(sock);
      sock.once('error', reject);
      m.next().then(() => resolve(m), reject); // the hello message
    });
  }
  constructor(sock) {
    this.sock = sock;
    this.buf = Buffer.alloc(0);
    this.waiting = [];
    this.id = 0;
    sock.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this.pump(); });
    sock.on('close', () => { for (const w of this.waiting) w.reject(new Error('Marionette closed the connection')); this.waiting = []; });
  }
  pump() {
    for (;;) {
      const colon = this.buf.indexOf(58); // ':'
      if (colon < 0) return;
      const len = Number(this.buf.subarray(0, colon).toString());
      if (this.buf.length < colon + 1 + len) return;
      const msg = JSON.parse(this.buf.subarray(colon + 1, colon + 1 + len).toString('utf8'));
      this.buf = this.buf.subarray(colon + 1 + len);
      const w = this.waiting.shift();
      if (w) w.resolve(msg);
    }
  }
  next() {
    return new Promise((resolve, reject) => this.waiting.push({ resolve, reject }));
  }
  async send(name, params = {}) {
    const body = Buffer.from(JSON.stringify([0, ++this.id, name, params]), 'utf8');
    const reply = this.next();
    this.sock.write(Buffer.concat([Buffer.from(`${body.length}:`), body]));
    const [, , error, result] = await reply;
    if (error) throw new Error(`${name}: ${error.error}: ${error.message}`);
    return result && 'value' in result && Object.keys(result).length === 1 ? result.value : result;
  }
  close() { this.sock.end(); }
}

async function session() {
  const m = await Marionette.connect(PORT).catch(() => fail('Firefox is not running (node tools/ff.mjs start).'));
  await m.send('WebDriver:NewSession', { capabilities: { alwaysMatch: { pageLoadStrategy: 'eager' } } });
  await m.send('WebDriver:SetTimeouts', { script: TIMEOUT_MS, pageLoad: TIMEOUT_MS });
  return m;
}

// The user's JS as the body of an async function: an expression is returned, statements run as written.
function body(src) {
  try {
    new Function(`return (${src}\n)`); // only compiled here, to see whether it is an expression
    return `return (${src}\n);`;
  } catch {
    return src;
  }
}

async function run(m, src) {
  const script = `const done = arguments[arguments.length - 1];
    (async () => { ${body(src)} })().then(
      (v) => done({ ok: v === undefined ? null : JSON.parse(JSON.stringify(v)) }),
      (e) => done({ err: String(e) + '\\n' + ((e && e.stack) || '') }));`;
  const r = await m.send('WebDriver:ExecuteAsyncScript', { script, args: [] });
  if (r && r.err) fail(r.err);
  return r ? r.ok : null;
}

function print(v) {
  console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 1));
}

async function toTab(m, handle) {
  await m.send('WebDriver:SwitchToWindow', { handle, focus: true });
}

// Tab handles are new in every Marionette session, so tabs are found by their address:
// the helper tab of exteval has an address of its own (EXT_PAGE); the main tab is the first
// other tab, or with --tab the first whose address has that text.
const EXT_PAGE = 'popup/popup.html?page&ytc-helper';

async function allTabs(m) {
  const out = [];
  for (const handle of await m.send('WebDriver:GetWindowHandles')) {
    await toTab(m, handle);
    out.push({ handle, url: await m.send('WebDriver:GetCurrentURL') });
  }
  return out;
}

async function mainTab(m) {
  const tabs = await allTabs(m);
  const t = flags.tab ? tabs.find((x) => x.url.includes(flags.tab)) : tabs.find((x) => !x.url.includes(EXT_PAGE));
  if (!t) fail(flags.tab ? `No tab with "${flags.tab}" in its address.` : 'No main tab.');
  await toTab(m, t.handle);
  return t;
}

// ---- processes ----

// Firefox on Windows starts through a small launcher process; the browser and its helper
// processes are the ones whose command line names this profile folder.
function ourProcesses() {
  const ps = `Get-CimInstance Win32_Process -Filter "Name='firefox.exe'" | Where-Object { $_.CommandLine -like '*${PROFILE.replace(/'/g, "''")}*' } | ForEach-Object { $_.ProcessId }`;
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
  return out.split(/\s+/).filter(Boolean).map(Number);
}

function writeUserJs() {
  fs.mkdirSync(PROFILE, { recursive: true });
  const lines = Object.entries(PREFS).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`);
  fs.writeFileSync(path.join(PROFILE, 'user.js'), lines.join('\n') + '\n');
}

async function start() {
  if (ourProcesses().length) fail('Already running (node tools/ff.mjs stop first).');
  writeUserJs();
  const child = spawn(FIREFOX, ['-headless', '-no-remote', '-profile', PROFILE, '-marionette', '-remote-allow-system-access', '--window-size=1400,1000'], {
    detached: true,
    stdio: 'ignore',
    // (Firefox 162 wants this beside the -remote-allow-system-access switch, or the
    // "chrome" commands below are refused.)
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
  });
  child.unref();
  let m = null;
  for (let i = 0; i < 60 && !m; i++) {
    await sleep(500);
    m = await Marionette.connect(PORT).catch(() => null);
  }
  if (!m) fail('Firefox did not open its Marionette port.');
  await m.send('WebDriver:NewSession', { capabilities: { alwaysMatch: { pageLoadStrategy: 'eager' } } });
  const pkg = flags.zip
    ? fs.readdirSync(path.join(ROOT, 'dist')).filter((f) => f.endsWith('-firefox.zip')).map((f) => path.join(ROOT, 'dist', f)).pop()
    : path.join(ROOT, 'dist', 'firefox');
  if (!pkg || !fs.existsSync(pkg)) fail('No Firefox package: run node tools/package.mjs --unpacked first.');
  const id = await m.send('Addon:Install', { path: pkg, temporary: true });
  await m.send('Marionette:SetContext', { value: 'chrome' });
  const host = await m.send('WebDriver:ExecuteScript', { script: `return WebExtensionPolicy.getByID(arguments[0])?.mozExtensionHostname || null;`, args: [id] });
  writeState({ id, base: `moz-extension://${host}/`, package: pkg });
  m.close();
  console.log(`Firefox started (processes ${ourProcesses().join(', ')}), add-on ${id} from ${path.relative(ROOT, pkg)} at moz-extension://${host}/`);
}

async function stop() {
  const m = await Marionette.connect(PORT).catch(() => null);
  if (m) {
    try {
      await m.send('WebDriver:NewSession', {});
      await m.send('Marionette:Quit', { flags: ['eForceQuit'] });
    } catch { /* it is going away */ }
  }
  for (let i = 0; i < 20 && ourProcesses().length; i++) await sleep(500);
  const left = ourProcesses();
  for (const pid of left) { try { process.kill(pid); } catch { /* already gone */ } }
  console.log(left.length ? `stopped; ended left-over processes ${left.join(', ')}` : 'stopped');
}

// The extension page used by exteval: one tab of its own, opened once.
async function extTab(m, state) {
  const t = (await allTabs(m)).find((x) => x.url.includes(EXT_PAGE));
  if (t) return toTab(m, t.handle);
  const { handle } = await m.send('WebDriver:NewWindow', { type: 'tab', focus: false });
  await toTab(m, handle);
  await m.send('WebDriver:Navigate', { url: state.base + EXT_PAGE });
}

async function main() {
  if (cmd === 'start') return start();
  if (cmd === 'stop') return stop();
  const state = readState();
  if (!state) fail('Not started (node tools/ff.mjs start).');
  const m = await session();
  try {
    if (cmd === 'info') {
      print({ id: state.id, base: state.base, package: state.package });
    } else if (cmd === 'open') {
      if (flags.new) {
        const { handle } = await m.send('WebDriver:NewWindow', { type: 'tab', focus: true });
        await toTab(m, handle);
      } else {
        await mainTab(m);
      }
      await m.send('WebDriver:Navigate', { url: args[0] });
      if (flags.wait) await sleep(flags.wait);
      print(await m.send('WebDriver:GetCurrentURL'));
    } else if (cmd === 'eval' || cmd === 'evalfile') {
      await mainTab(m);
      print(await run(m, cmd === 'eval' ? args[0] : fs.readFileSync(args[0], 'utf8')));
    } else if (cmd === 'exteval' || cmd === 'extevalfile') {
      await extTab(m, state);
      print(await run(m, cmd === 'exteval' ? args[0] : fs.readFileSync(args[0], 'utf8')));
    } else if (cmd === 'chrome') {
      await m.send('Marionette:SetContext', { value: 'chrome' });
      print(await run(m, args[0]));
    } else if (cmd === 'errors') {
      await m.send('Marionette:SetContext', { value: 'chrome' });
      const all = !!flags.all;
      print(await run(m, `Services.console.getMessageArray().map((msg) => {
          const e = msg instanceof Ci.nsIScriptError ? msg : null;
          return { warn: !!(e && (e.flags & Ci.nsIScriptError.warningFlag)), source: e ? e.sourceName + ':' + e.lineNumber : '', text: e ? e.errorMessage : msg.message };
        }).filter((x) => ${all} ? true : /moz-extension:|YT Customizer|${state.base.slice(16, -1)}/.test(x.source + ' ' + x.text))`));
    } else if (cmd === 'tabs') {
      print((await allTabs(m)).map((t) => t.url).join('\n'));
    } else if (cmd === 'shot') {
      await mainTab(m);
      const png = await m.send('WebDriver:TakeScreenshot', { full: false, hash: false });
      fs.writeFileSync(args[0], Buffer.from(png, 'base64'));
      print(`wrote ${args[0]}`);
    } else {
      fail(`Unknown command: ${cmd}`);
    }
  } finally {
    m.close();
  }
}

main().catch((e) => fail(e.stack || e));
