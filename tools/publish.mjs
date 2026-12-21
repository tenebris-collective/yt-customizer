// Publishes the working copy (extension-dev\) to the folder the user's browser has loaded
// (extension\).
//
// Copies every file over, removes files that are no longer in the working copy, and then
// writes the current date and time into dev-version.txt (in both folders). A browser that
// has extension\ loaded ("Load unpacked") notices the new stamp the next time a YouTube
// page loads in it, reloads the extension and that page (src\background.js does this).
//
// Until this runs, nothing that is edited in extension-dev\ reaches the user's browser.
// Run it only when the files are complete and tested:   node tools/publish.mjs
import { cpSync, existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'extension-dev');
const to = join(root, 'extension');
const STAMP = 'dev-version.txt';

if (!existsSync(join(from, 'manifest.json'))) {
  console.error('nothing to publish: extension-dev\\manifest.json is missing');
  process.exit(1);
}

// Every file under a folder, as paths relative to it.
function files(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full, base));
    else out.push(relative(base, full));
  }
  return out;
}

const wanted = new Set(files(from));
let removed = 0;
for (const file of files(to)) {
  if (wanted.has(file) || file === STAMP) continue;
  rmSync(join(to, file));
  removed++;
}
cpSync(from, to, { recursive: true, force: true });

const d = new Date();
const two = (n) => String(n).padStart(2, '0');
const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
writeFileSync(join(from, STAMP), stamp + '\n', 'utf8');
writeFileSync(join(to, STAMP), stamp + '\n', 'utf8');
console.log(`published ${stamp} (${wanted.size} files copied, ${removed} removed)`);
