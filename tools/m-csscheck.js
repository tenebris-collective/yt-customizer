(() => {
  const text = document.getElementById('ytc-style').textContent;
  const split = (list) => { const out = []; let d = 0; let s = 0; for (let i = 0; i < list.length; i += 1) { const c = list[i]; if (c === '(' || c === '[') d += 1; else if (c === ')' || c === ']') d -= 1; else if (c === ',' && d === 0) { out.push(list.slice(s, i).trim()); s = i + 1; } } out.push(list.slice(s).trim()); return out; };
  const bad = []; let single = 0; let depth = 0; let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') {
      if (depth === 0) {
        const sel = text.slice(start, i).trim();
        if (!sel.startsWith('@')) for (const one of split(sel)) { single += 1; if (!CSS.supports(`selector(${one})`)) bad.push(one); }
      }
      depth += 1;
    } else if (ch === '}') { depth -= 1; if (depth === 0) start = i + 1; }
  }
  const short = (s) => s.replace(/:not\(:has\(ad-slot-renderer[^)]*\)\)/g, ':not(:has(ADS))');
  return { single, bad: bad.length, kinds: [...new Set(bad.map((b) => short(b).replace(/ytc-page="\w+"/, 'ytc-page=X')))].slice(0, 6) };
})()
