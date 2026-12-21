// Makes the two packages that browsers and their add-on stores take, from one folder:
//
//   dist\yt-customizer-<version>-chromium.zip   Chrome, Edge, Brave, Opera, Vivaldi (Chrome Web
//                                               Store, Edge Add-ons, Opera add-ons)
//   dist\yt-customizer-<version>-firefox.zip    Firefox on the PC and Firefox for Android
//                                               (addons.mozilla.org)
//
//   node tools/package.mjs               from extension-dev\ (the working copy)
//   node tools/package.mjs --published   from extension\ (the published copy)
//   node tools/package.mjs --unpacked    also writes each package as a folder next to the zip
//                                        (dist\chromium\, dist\firefox\), to load or lint it
//
// The source folder is never changed. The Firefox package gets its manifest changed here,
// in the copy only (the same change the Android app's build makes, see PrepareExtension in
// android-test\app\build.gradle, plus what addons.mozilla.org asks for).
//
// No npm packages: the zip is written here with node:zlib. Names inside the zip use "/"
// (Firefox refuses a package whose names use "\").

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const flags = new Set(process.argv.slice(2));
const SOURCE = path.join(ROOT, flags.has('--published') ? 'extension' : 'extension-dev');
const DIST = path.join(ROOT, 'dist');

// Firefox wants a fixed id; the saved settings belong to it. The Android app uses the same
// one (geckoExtensionId in android-test\app\build.gradle). Never change it.
const GECKO_ID = '{5b0e7c2a-9d14-4f63-8a1e-3c7b2f90d6a4}';
// The oldest Firefox that has everything the extension uses:
//   128  content scripts with "world": "MAIN" (the page scripts need it)
//   140  data_collection_permissions (on Android: 142), which addons.mozilla.org requires
//        for a new add-on since 3 November 2025; 140 is also the current ESR.
const FIREFOX_MIN = '140.0';
const FIREFOX_ANDROID_MIN = '142.0';

// Files a store package must not carry.
//   dev-version.txt: the stamp of the self-update for folder copies (background.js). Without
//   it that self-update can never start: background.js reads the stamp as "none" and stops.
//   This matters on Firefox, where a store copy has no update_url in its manifest either.
const STAMP = 'dev-version.txt';
const LEAVE_OUT = new Set([STAMP]);
const PUBLISHED = path.join(ROOT, 'extension');

// Are the files being packaged the published ones?
function samePublished() {
  if (SOURCE === PUBLISHED) return true;
  const a = listFiles(SOURCE);
  const b = listFiles(PUBLISHED);
  return a.length === b.length && a.every((name, i) => name === b[i]
    && fs.readFileSync(path.join(SOURCE, name)).equals(fs.readFileSync(path.join(PUBLISHED, name))));
}

function listFiles(dir, base = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue; // hidden files (editor and system leftovers)
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), rel));
    else if (entry.isFile() && !LEAVE_OUT.has(rel)) out.push(rel);
  }
  return out.sort();
}

function firefoxManifest(manifest) {
  const m = structuredClone(manifest);
  const specific = m.browser_specific_settings ?? {};
  specific.gecko = {
    ...(specific.gecko ?? {}),
    id: GECKO_ID,
    strict_min_version: FIREFOX_MIN,
    // The extension collects nothing and sends nothing anywhere.
    data_collection_permissions: { required: ['none'] },
  };
  // Present = the add-on is offered for Firefox for Android too.
  specific.gecko_android = { ...(specific.gecko_android ?? {}), strict_min_version: FIREFOX_ANDROID_MIN };
  m.browser_specific_settings = specific;
  // Firefox has no service worker for extensions: it runs the same file as a background script.
  if (m.background?.service_worker) {
    m.background = { ...m.background, scripts: [m.background.service_worker] };
    delete m.background.service_worker;
  }
  return m;
}

// ---- zip ----

// DOS date and time, as zip stores them.
function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

function makeZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  const { time, date } = dosTime(new Date());
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const stored = packed.length >= data.length; // tiny or packed files: keep as they are
    const body = stored ? data : packed;
    const crc = zlib.crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, body);

    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4); // made by
    head.writeUInt16LE(20, 6); // version needed
    head.writeUInt16LE(0x0800, 8);
    head.writeUInt16LE(stored ? 0 : 8, 10);
    head.writeUInt16LE(time, 12);
    head.writeUInt16LE(date, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(body.length, 20);
    head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(nameBuf.length, 28);
    // extra, comment, disk, internal attributes, external attributes: all 0
    head.writeUInt32LE(offset, 42);
    central.push(head, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBuf, end]);
}

// ---- main ----

const manifestText = fs.readFileSync(path.join(SOURCE, 'manifest.json'), 'utf8');
const manifest = JSON.parse(manifestText);
const files = listFiles(SOURCE);
const read = (rel) => fs.readFileSync(path.join(SOURCE, ...rel.split('/')));

const packages = {
  chromium: files.map((name) => ({ name, data: read(name) })),
  firefox: files.map((name) => ({
    name,
    data: name === 'manifest.json'
      ? Buffer.from(JSON.stringify(firefoxManifest(manifest), null, 2) + '\n', 'utf8')
      : read(name),
  })),
};

// The donation reminders ("asking for support" in src\settings.js) and the packages:
//  - Test mode (SUPPORT_TEST = true) is for trying out. The unpacked folders get the files
//    as they are, so the browser that loads dist\chromium can stay in test mode. A package
//    for a store ALWAYS has test mode switched off, in its own copy of settings.js.
//  - Without the real donation address (empty, or the placeholder) no package for a store
//    is made at all, and one made earlier is taken away so that it cannot be uploaded by
//    mistake.
const settingsText = read('src/settings.js').toString('utf8');
const testCopy = /const SUPPORT_URL = '(https:\/\/ko-fi\.com\/)?'/.test(settingsText);
const testMode = /const SUPPORT_TEST = true\b/.test(settingsText);
const storeSettings = settingsText.replace('const SUPPORT_TEST = true;', 'const SUPPORT_TEST = false;');
if (!testCopy && !storeSettings.includes('const SUPPORT_TEST = false;')) {
  console.error('SUPPORT_TEST was not found in src/settings.js as expected: test mode could not be switched off for the store packages. Nothing written.');
  process.exit(1);
}
const forStore = (entries) => entries.map((entry) => (entry.name === 'src/settings.js'
  ? { name: entry.name, data: Buffer.from(storeSettings, 'utf8') }
  : entry));

fs.mkdirSync(DIST, { recursive: true });
console.log(`from ${path.relative(ROOT, SOURCE)}\\ , version ${manifest.version}, ${files.length} files`);
if (testCopy) console.log('NO DONATION ADDRESS (empty or the placeholder): no store packages');
else if (testMode) console.log('test mode is on in the source: switched OFF in the store packages, left on in the unpacked folders');
for (const [kind, entries] of Object.entries(packages)) {
  const zipPath = path.join(DIST, `yt-customizer-${manifest.version}-${kind}.zip`);
  if (testCopy) {
    if (fs.existsSync(zipPath)) {
      fs.rmSync(zipPath);
      console.log(`removed ${path.relative(ROOT, zipPath)}`);
    }
  } else {
    const zip = makeZip(forStore(entries));
    fs.writeFileSync(zipPath, zip);
    console.log(`wrote ${path.relative(ROOT, zipPath)}  ${(zip.length / 1024).toFixed(1)} KB`);
  }
  if (flags.has('--unpacked')) {
    const dir = path.join(DIST, kind);
    // dist\chromium is loaded as it is by a browser in daily use ("Load unpacked"), so it
    // only ever gets the published files, and it carries the stamp of the self-update
    // (background.js): that browser then takes a new build by itself, on the next
    // YouTube page. The stamp is written last, when all the other files are in place.
    const live = kind === 'chromium';
    if (live && !samePublished()) {
      console.log(`left ${path.relative(ROOT, dir)}\\ as it is: the files differ from the published ones (publish first, or use --published)`);
      continue;
    }
    fs.rmSync(dir, { recursive: true, force: true });
    for (const { name, data } of entries) {
      const to = path.join(dir, ...name.split('/'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, data);
    }
    const stamp = path.join(PUBLISHED, STAMP);
    if (live && fs.existsSync(stamp)) fs.copyFileSync(stamp, path.join(dir, STAMP));
    console.log(`wrote ${path.relative(ROOT, dir)}\\ (unpacked)`);
  }
}
