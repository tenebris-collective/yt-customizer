// Prints the diary the extension's self-update keeps (see extension\src\background.js):
// when it reloaded the extension, and what happened after. For looking into a report like
// "the icon did nothing".
//
//   node tools/devlog.mjs "<profile folder>"
//
// The profile folder is the one that holds "Local Extension Settings", for example
//   %LOCALAPPDATA%\BraveSoftware\Brave-Browser\User Data\Profile 3     (the user's test profile)
//   .test-browser-guest\Default                                        (a test browser)
// The files are only read, also while that browser is running.
import { closeSync, fstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';

const ID = 'mibnfkcbpgenbdeafkonjmnakbnpgpmc';
const profile = process.argv[2];
if (!profile) {
  console.error('usage: node tools/devlog.mjs "<profile folder>"');
  process.exit(1);
}
const dir = join(profile, 'Local Extension Settings', ID);

let names;
try {
  names = readdirSync(dir);
} catch {
  console.log('no stored data of the extension in this profile');
  process.exit(0);
}

function read(file) {
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const buf = Buffer.alloc(size);
    readSync(fd, buf, 0, size, 0);
    return buf;
  } finally {
    closeSync(fd);
  }
}

// The browser keeps the newest writes as plain text in the .log files of this folder. The
// diary is written whole each time, so the last copy that can be read is the current one.
let newest = null;
for (const name of names.filter((n) => n.endsWith('.log')).sort()) {
  const text = read(join(dir, name)).toString('latin1');
  for (let at = text.indexOf('devLog'); at !== -1; at = text.indexOf('devLog', at + 1)) {
    const start = text.indexOf('[', at);
    if (start === -1 || start - at > 16) continue;
    const end = text.indexOf('"]', start);
    if (end === -1) continue;
    try {
      const lines = JSON.parse(text.slice(start, end + 2));
      if (Array.isArray(lines) && lines.every((l) => typeof l === 'string')) newest = lines;
    } catch {
      // a copy cut in two by the file's own layout; an earlier or later one will do
    }
  }
}

if (!newest) console.log('no diary found (nothing written yet, or the browser has packed it away)');
else console.log(newest.join('\n'));
