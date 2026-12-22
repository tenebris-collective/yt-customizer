// Health check: does YouTube still have what this extension needs?
//
// YouTube changes its pages without notice, and most of what breaks then breaks silently
// (a feature just stops doing anything). tools/yt-inventory.mjs lists every anchor the
// extension needs from YouTube, each with a small test. This tool loads real YouTube pages
// in one of the test browsers, runs the tests and says which anchors are gone, which
// feature that is and which source file to open.
//
//   node tools/health.mjs lint            no browser: the inventory itself is sound, and every
//                                         text it names still occurs in the source files
//   node tools/health.mjs desktop-guest   signed-out test Brave (tools/tb.mjs --guest); the tool
//                                         starts and stops it. Search, video and channel pages.
//   node tools/health.mjs desktop         signed-in test Brave (tools/tb.mjs). Home,
//                                         Subscriptions and "All subscriptions" ONLY.
//   node tools/health.mjs phone-guest     the signed-out test app on the Android emulator
//                                         (com.ytcustomizer.browsertest.guest, tools/gv.mjs)
//   node tools/health.mjs phone           the signed-in test app (.dev). Home and Subscriptions ONLY.
//
// Options:  --only <text>   run only the checks whose id or feature contains the text
//           --keep          leave the desktop test browser running afterwards
//           --settle <ms>   how long a page gets to draw before it is tested (default 9000)
//
// Rules this tool keeps (they are the project's rules, see CLAUDE.md):
//  - in a signed-in place it never opens a video, a search or a channel page (that would
//    land in the account's history): signed-in checks may only name the pages listed above;
//  - it prints only what the tests return: true, "skip: ...", or a short text about what is
//    missing. Tests never return titles, names or addresses of videos.
//  - the emulator must be running for the phone runs (how: CLAUDE.md); a phone on a cable
//    is never used (ANDROID_SERIAL is set to the emulator unless it is set already).
//
// Exit code: 0 when nothing failed, 1 otherwise.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PAGES, CHECKS } from './yt-inventory.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOLS, '..');
const SRC = path.join(ROOT, 'extension-dev', 'src');
const SIGNED_IN_PAGES = { desktop: ['home', 'subs', 'channels'], phone: ['home', 'subs'] };
const TARGETS = {
  'desktop-guest': { site: 'desktop', signedIn: false },
  desktop: { site: 'desktop', signedIn: true },
  'phone-guest': { site: 'phone', signedIn: false, pkg: 'com.ytcustomizer.browsertest.guest' },
  phone: { site: 'phone', signedIn: true, pkg: 'com.ytcustomizer.browsertest.dev' },
};
const BREAKS = ['silent', 'fallback', 'loud', 'harmful'];

const argv = process.argv.slice(2);
const cmd = argv.shift();
const opt = { only: '', keep: false, settle: 9000 };
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--only') opt.only = argv[++i] || '';
  else if (argv[i] === '--keep') opt.keep = true;
  else if (argv[i] === '--settle') opt.settle = Number(argv[++i]) || opt.settle;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function run(tool, args, { quiet = false } = {}) {
  const res = spawnSync(process.execPath, [path.join(TOOLS, tool), ...args], { encoding: 'utf8', timeout: 90000 });
  if (res.status !== 0 && !quiet) throw new Error(`${tool} ${args[0]}: ${(res.stderr || res.stdout || '').trim().split('\n').pop()}`);
  return (res.stdout || '').trim();
}

// ---- lint: the inventory against itself and against the source ----

function lint() {
  const problems = [];
  const ids = new Set();
  const sources = new Map();
  const source = (file) => {
    if (!sources.has(file)) {
      const full = path.join(SRC, file);
      sources.set(file, fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null);
    }
    return sources.get(file);
  };
  for (const c of CHECKS) {
    const say = (what) => problems.push(`${c.id || '(no id)'}: ${what}`);
    if (!c.id || ids.has(c.id)) say('id missing or used twice');
    ids.add(c.id);
    if (!PAGES[c.site]) say(`site "${c.site}" is not desktop or phone`);
    else if (!PAGES[c.site][c.page]) say(`page "${c.page}" is not in PAGES.${c.site}`);
    else if (c.signedIn && !SIGNED_IN_PAGES[c.site].includes(c.page)) say(`signed in, but page "${c.page}" may only be opened signed out`);
    if (!BREAKS.includes(c.breaks)) say(`breaks "${c.breaks}" is not one of ${BREAKS.join(', ')}`);
    if (!c.feature || !c.what) say('feature or what is missing');
    if (typeof c.test !== 'string' || !c.test.trim()) say('test is missing');
    else {
      try {
        new Function(`return (${c.test});`); // parsed only, never run here
      } catch (error) {
        say(`test is not valid JS: ${error.message}`);
      }
    }
    const files = Array.isArray(c.files) ? c.files : [];
    if (!files.length) say('files is empty');
    for (const f of files) if (source(f) === null) say(`file ${f} is not in extension-dev/src`);
    for (const text of Array.isArray(c.uses) ? c.uses : []) {
      if (!files.some((f) => (source(f) || '').includes(text))) say(`the source no longer has ${JSON.stringify(text)} in ${files.join(', ')} (the code changed: bring this check up to date)`);
    }
  }
  const count = (site, signedIn) => CHECKS.filter((c) => c.site === site && !!c.signedIn === signedIn).length;
  console.log(`${CHECKS.length} checks: desktop ${count('desktop', false)} signed out + ${count('desktop', true)} signed in, phone ${count('phone', false)} signed out + ${count('phone', true)} signed in`);
  for (const p of problems) console.log('PROBLEM  ' + p);
  console.log(problems.length ? `${problems.length} problem(s)` : 'inventory OK');
  return problems.length ? 1 : 0;
}

// ---- running the tests in a page ----

// One expression for all the tests of a page; each runs on its own. It also reads the
// flags the extension itself puts on the page when a feature found YouTube changed.
function expression(checks) {
  const tests = checks.map((c) => `${JSON.stringify(c.id)}: () => (${c.test})`).join(',\n');
  return `(() => {
  const tests = {\n${tests}\n};
  const out = {};
  for (const id of Object.keys(tests)) {
    try {
      const got = tests[id]();
      out[id] = got === true ? true : typeof got === 'string' ? got.slice(0, 200) : 'the test gave ' + String(got);
    } catch (error) {
      out[id] = 'the test threw: ' + String(error && error.message).slice(0, 160);
    }
  }
  const flags = [];
  const root = document.documentElement;
  for (const name of ['ytc-guide-off', 'ytc-logo-off', 'ytc-channels-off', 'ytc-search-off', 'ytc-bar-off']) if (root.hasAttribute(name)) flags.push(name + (root.getAttribute(name) ? '=' + root.getAttribute(name) : ''));
  const fallback = document.querySelectorAll('[ytc-fallback]').length;
  if (fallback) flags.push('ytc-fallback on ' + fallback + ' grid(s)');
  return JSON.stringify({ out, flags, path: location.pathname });
})()`;
}

function evalIn(target, js) {
  const file = path.join(os.tmpdir(), `ytc-health-${process.pid}.js`);
  fs.writeFileSync(file, js);
  try {
    const text = target.site === 'desktop'
      ? run('tb.mjs', ['evalfile', file, '--tab', 'youtube.com', ...(target.signedIn ? [] : ['--guest'])])
      : run('gv.mjs', ['evalfile', file, '--pkg', target.pkg]);
    return JSON.parse(text);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

async function open(target, url, first) {
  if (target.site === 'desktop') {
    const guest = target.signedIn ? [] : ['--guest'];
    run('tb.mjs', ['open', url, ...(first ? [] : ['--tab', 'youtube.com']), ...guest]);
    await sleep(opt.settle);
    run('tb.mjs', ['front', '--tab', 'youtube.com', ...guest]); // a hidden tab draws only once it is in front
    await sleep(3000);
  } else {
    const load = () => run('gv.mjs', ['open', url, '--wait', String(opt.settle), '--pkg', target.pkg]);
    try { load(); } catch { load(); } // the app sometimes misses one answer
    await sleep(2000);
  }
}

async function start(target) {
  if (target.site === 'desktop') {
    console.log(run('tb.mjs', ['start', ...(target.signedIn ? [] : ['--guest'])]).split('\n').pop());
    await sleep(6000);
    return;
  }
  if (!process.env.ANDROID_SERIAL) process.env.ANDROID_SERIAL = 'emulator-5554';
  const adb = path.join(process.env.ANDROID_HOME || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'), 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
  const booted = spawnSync(adb, ['-s', process.env.ANDROID_SERIAL, 'shell', 'getprop', 'sys.boot_completed'], { encoding: 'utf8', timeout: 20000 });
  if (!/1/.test(booted.stdout || '')) throw new Error(`the emulator (${process.env.ANDROID_SERIAL}) is not running: start it first (CLAUDE.md, "Android emulator")`);
  spawnSync(adb, ['-s', process.env.ANDROID_SERIAL, 'shell', 'am', 'start', '-n', `${target.pkg}/com.ytcustomizer.browsertest.MainActivity`], { encoding: 'utf8', timeout: 20000 });
  await sleep(12000);
}

function stop(target) {
  if (target.site === 'desktop' && !opt.keep) run('tb.mjs', ['stop', ...(target.signedIn ? [] : ['--guest'])], { quiet: true });
}

async function check(name) {
  const target = TARGETS[name];
  const wanted = CHECKS.filter((c) => c.site === target.site && !!c.signedIn === target.signedIn
    && (!opt.only || c.id.includes(opt.only) || String(c.feature).includes(opt.only)));
  if (target.signedIn) {
    const bad = wanted.filter((c) => !SIGNED_IN_PAGES[target.site].includes(c.page));
    if (bad.length) throw new Error(`signed in, these checks name a page that may only be opened signed out: ${bad.map((c) => c.id).join(', ')}`);
  }
  if (!wanted.length) {
    console.log('no checks for ' + name);
    return 0;
  }
  const pages = [...new Set(wanted.map((c) => c.page))];
  let failed = 0;
  let skipped = 0;
  let ok = 0;
  await start(target);
  try {
    let first = true;
    for (const page of pages) {
      const checks = wanted.filter((c) => c.page === page);
      console.log(`\n== ${name}: ${page} (${checks.length} checks)`);
      let got;
      try {
        await open(target, PAGES[target.site][page], first);
        first = false;
        got = evalIn(target, expression(checks));
      } catch (error) {
        console.log(`FAIL  the page could not be tested: ${error.message}`);
        failed += checks.length;
        continue;
      }
      if (got.flags.length) console.log(`note  the extension itself reports: ${got.flags.join(', ')}`);
      for (const c of checks) {
        const result = got.out[c.id];
        if (result === true) {
          ok += 1;
        } else if (typeof result === 'string' && result.startsWith('skip:')) {
          skipped += 1;
          console.log(`skip  ${c.id}  ${result.slice(5).trim()}`);
        } else {
          failed += 1;
          console.log(`FAIL  ${c.id}  [${c.feature}, breaks: ${c.breaks}]  ${result}`);
          console.log(`      ${c.what}`);
          console.log(`      look in: ${c.files.map((f) => 'extension-dev/src/' + f).join(', ')}`);
        }
      }
    }
  } finally {
    stop(target);
  }
  console.log(`\n${name}: ${ok} ok, ${skipped} skipped, ${failed} FAILED`);
  return failed ? 1 : 0;
}

if (cmd === 'lint') {
  process.exit(lint());
} else if (TARGETS[cmd]) {
  const sound = lint();
  if (sound) {
    console.log('fix the inventory first');
    process.exit(1);
  }
  check(cmd).then((code) => process.exit(code), (error) => {
    console.error(String(error && error.message || error));
    process.exit(1);
  });
} else {
  console.log('usage: node tools/health.mjs lint | desktop-guest | desktop | phone-guest | phone  [--only text] [--keep] [--settle ms]');
  process.exit(cmd ? 1 : 0);
}
