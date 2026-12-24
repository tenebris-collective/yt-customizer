// Is YouTube the same for everybody? Opens it as several new visitors and runs the checks of
// yt-inventory.mjs for each. YouTube gives new builds of its pages to some visitors first, and
// health.mjs sees only the build that one test browser was given.
//
//   node tools/visitors.mjs [--visitors 8] [--only watch]
//
// Signed out, desktop site, without the extension (the checks look at YouTube's side only).
// Prints every check that failed for somebody, and for how many. Exit code 1 if there is one.
// Uses a browser of its own with an empty folder in the temp directory, removed at the end.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CHECKS, PAGES } from './yt-inventory.mjs';

const arg = (name, usual) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : usual);
const VISITORS = Math.min(Number(arg('--visitors', 8)) || 8, 24);
const ONLY = arg('--only', '');
const SIDE_BY_SIDE = 3;
const SETTLE_MS = 4000;
const PATIENCE_MS = 25000; // a page that is still loading is not another build: a failed check is tried again for so long
const BRAVE = process.env.BRAVE_EXE || (process.platform === 'linux' ? '/opt/brave.com/brave/brave' : 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe');
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

const checks = CHECKS.filter((c) => c.site === 'desktop' && !c.signedIn && c.feature !== 'presets' && !c.files.includes('presets.js') && (!ONLY || c.page === ONLY));
const pages = [...new Set(checks.map((c) => c.page))];
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ytc-visitors-'));
const browser = spawn(BRAVE, ['--headless=new', '--mute-audio', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${folder}`, '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });

let socket;
let count = 0;
const waiting = new Map();
const send = (method, params = {}, sessionId) => new Promise((done, failed) => {
  const id = ++count;
  const timer = setTimeout(() => { waiting.delete(id); failed(new Error(`${method}: no answer`)); }, 30000);
  waiting.set(id, (m) => { clearTimeout(timer); if (m.error) failed(new Error(m.error.message)); else done(m.result); });
  socket.send(JSON.stringify({ id, method, params, sessionId }));
});

async function connect() {
  const file = path.join(folder, 'DevToolsActivePort');
  for (let i = 0; i < 60 && !fs.existsSync(file); i++) await sleep(250);
  await sleep(200);
  const [port, where] = fs.readFileSync(file, 'utf8').trim().split('\n');
  socket = new WebSocket(`ws://127.0.0.1:${port}${where}`);
  await new Promise((done, failed) => { socket.onopen = done; socket.onerror = failed; });
  socket.onmessage = (event) => { const m = JSON.parse(event.data); const f = waiting.get(m.id); if (f) { waiting.delete(m.id); f(m); } };
}

const failures = new Map(); // id of a check -> { what it said: how many visitors }
let seen = 0;

async function visit() {
  const { browserContextId } = await send('Target.createBrowserContext');
  try {
    // The cookie question answered with "reject all", as a visitor would.
    await send('Storage.setCookies', { browserContextId, cookies: [{ name: 'SOCS', value: 'CAE', domain: '.youtube.com', path: '/', secure: true }] });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const run = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result.value;
    for (const page of pages) {
      await send('Page.navigate', { url: PAGES.desktop[page] }, sessionId);
      await sleep(SETTLE_MS);
      let open = checks.filter((x) => x.page === page).map((c) => ({ c, got: '' }));
      for (const until = Date.now() + PATIENCE_MS; ;) {
        for (const one of open) one.got = await run(`(() => { try { return (${one.c.test}); } catch (error) { return 'the test threw: ' + error.message; } })()`);
        open = open.filter(({ got }) => got !== true && !String(got).startsWith('skip'));
        if (!open.length || Date.now() > until) break;
        await sleep(1500);
      }
      for (const { c, got } of open) {
        const said = failures.get(c.id) || {};
        said[got] = (said[got] || 0) + 1;
        failures.set(c.id, said);
      }
    }
    seen += 1;
  } finally {
    await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

try {
  await connect();
  let left = VISITORS;
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, async () => {
    while (left-- > 0) await visit().catch((error) => console.log(`one visitor was lost: ${error.message}`));
  }));
} finally {
  browser.kill();
  await sleep(800);
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
}
for (const [id, said] of failures) {
  const c = CHECKS.find((x) => x.id === id);
  for (const [what, n] of Object.entries(said)) console.log(`${n}/${seen}  ${id}  [${c.feature}, ${c.files.join(' ')}]  ${what}`);
}
console.log(`${seen} visitors, ${checks.length} checks each, ${failures.size} failed for somebody`);
process.exit(failures.size || !seen ? 1 : 0);
