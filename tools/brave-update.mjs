// Brings fixes that the home server published by itself into the owner's own Brave.
//
// The server uploads a tested fix to GitHub with a version tag (v0.1.5, ...). This script
// takes the newest tag and, when it is newer than what dist\chromium\ holds, writes that
// version's extension files there. Brave has that folder loaded and takes the new files by
// itself on the next YouTube page (src\background.js), so the stamp is written last.
// It never touches the working copy (extension-dev\), only fetches from GitHub.
//
//   node tools/brave-update.mjs [--check] [--to <folder>] [--tag <tag>]
// Runs by itself through the Windows task "YT Customizer update".
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
const TO = path.resolve(opt('--to') || path.join(ROOT, 'dist', 'chromium'));
const FROM = 'extension-dev/';
const STAMP = 'dev-version.txt';
const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { windowsHide: true, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const num = (v) => v.replace(/^v/, '').split('.').map(Number);
const newer = (a, b) => { const x = num(a); const y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

if (!opt('--tag')) git('fetch', '-q', 'origin', 'main', 'refs/tags/v*:refs/tags/v*');
const tags = git('tag', '--list', 'v*').toString().split(/\s+/).filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
const tag = opt('--tag') || tags.reduce((best, t) => (!best || newer(t, best) ? t : best), null);
const have = JSON.parse(fs.readFileSync(path.join(TO, 'manifest.json'), 'utf8')).version;
if (!tag) { console.log(`no published version tags yet; Brave has ${have}`); process.exit(0); }
// Only what is really on GitHub's main branch.
if (!opt('--tag')) git('merge-base', '--is-ancestor', tag, 'origin/main');
const version = JSON.parse(git('show', `${tag}:${FROM}manifest.json`)).version;
if (!opt('--tag') && !newer(version, have)) { console.log(`up to date: ${have}`); process.exit(0); }
if (argv.includes('--check')) { console.log(`would update ${have} -> ${version}`); process.exit(0); }

// Read everything first, so that a problem stops it before the first file is written.
const names = git('ls-tree', '-r', '--name-only', '-z', tag, FROM).toString().split('\0').filter(Boolean).map((n) => n.slice(FROM.length));
if (!names.includes('manifest.json') || !names.includes(STAMP)) throw new Error('the published version is not complete');
const data = new Map(names.map((n) => [n, git('show', `${tag}:${FROM}${n}`)]));
const wanted = new Set(names);
for (const n of names.filter((x) => x !== STAMP)) {
  const to = path.join(TO, n);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, data.get(n));
}
for (const e of fs.readdirSync(TO, { recursive: true, withFileTypes: true })) {
  if (!e.isFile()) continue;
  const full = path.join(e.parentPath, e.name);
  if (!wanted.has(path.relative(TO, full).replaceAll('\\', '/'))) fs.rmSync(full);
}
fs.writeFileSync(path.join(TO, STAMP), data.get(STAMP));
console.log(`updated ${have} -> ${version}`);
