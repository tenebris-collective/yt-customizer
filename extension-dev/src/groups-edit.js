// Subscription groups: making and changing them, on YouTube's "All subscriptions" page
// (/feed/channels). Runs on the extension's side, after settings.js, where the groups are
// kept (cleanGroups, changeGroups). Showing the videos of a group is done elsewhere.
//
// Beside the page's heading stand the groups as buttons, and "+ New group". A click on a
// group starts "edit mode" for it: every channel's picture then has a button of ours over
// it that puts the channel into the group or takes it out again:
//   a big green tick   it is in this group
//   a grey tick        it is in another group only (it can still be added to this one)
//   a grey "+"         it is in none; shown while the pointer is on the picture
// Outside edit mode nothing lies over the channels and everything is YouTube's own.
//
// Which channel a card is about is written on it by page-groups.js (ytc-channel). YouTube
// loads the cards in batches and can use one again for another channel, so nothing is
// remembered per card: what a mark shows, and what a click does, always follows that id.
//
// Depends on (2026-12): ytd-browse[page-subtype="subscriptions-channels"], its
// #page-header-container (else the buttons stand above the list), and in a
// ytd-channel-renderer: #avatar-section, #avatar, #channel-title #text, a.channel-link.
(() => {
  'use strict';

  const { YTC } = globalThis;
  const root = document.documentElement;
  const PAGE = 'ytd-browse[page-subtype="subscriptions-channels"]';
  const CARD = 'ytd-channel-renderer';
  const BOX = 'ytc-gedit';
  const STRIP = 'ytc-gedit-strip';
  const PICK = 'ytc-gpick';
  const HOST = 'ytc-gedit-host'; // on the row of the heading while the buttons are in it
  const EDITING = 'ytc-gedit-on'; // on <html> in edit mode
  const STYLE = 'ytc-gedit-style';
  const CHANNEL_ID = /^UC[\w-]{10,38}$/;

  const INK = 'var(--yt-sys-color-baseline--text-primary,var(--yt-spec-text-primary,#0f0f0f))';
  const INK2 = 'var(--yt-sys-color-baseline--text-secondary,var(--yt-spec-text-secondary,#606060))';
  const AREA = `${PAGE} ${CARD} #avatar-section`;
  const CSS = `
.${BOX},.${STRIP}{--g-chip:rgba(0,0,0,.05);--g-over:rgba(0,0,0,.1);--g-on:#0f0f0f;--g-on-ink:#fff;--g-line:rgba(0,0,0,.2);--g-paper:#fff;--g-red:#c00;box-sizing:border-box;color:${INK};font-family:Roboto,Arial,sans-serif;font-size:14px;line-height:20px}
html[dark] .${BOX},html[dark] .${STRIP}{--g-chip:rgba(255,255,255,.1);--g-over:rgba(255,255,255,.2);--g-on:#f1f1f1;--g-on-ink:#0f0f0f;--g-line:rgba(255,255,255,.25);--g-paper:#0f0f0f;--g-red:#ff8983}
.${BOX}{flex:1 1 320px;min-width:0;max-width:100%;padding:8px 0;display:flex;flex-direction:column;gap:10px}
.${BOX} [hidden],.${STRIP}[hidden]{display:none !important}
.${BOX} .g-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.${BOX} button,.${STRIP} button{all:unset;box-sizing:border-box;flex:none;max-width:100%;height:32px;padding:0 12px;border-radius:8px;background:var(--g-chip);color:inherit;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:8px;white-space:nowrap;user-select:none}
.${BOX} button:hover,.${STRIP} button:hover{background:var(--g-over)}
.${BOX} button:focus-visible,.${STRIP} button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.${BOX} button:disabled{opacity:.5;cursor:default}
.${BOX} button[aria-pressed="true"],.${BOX} button.g-main,.${STRIP} button.g-main{background:var(--g-on);color:var(--g-on-ink)}
.${BOX} button[aria-pressed="true"]:focus-visible,.${BOX} button.g-main:focus-visible,.${STRIP} button.g-main:focus-visible{outline-color:var(--g-on)}
.${BOX} button.g-red{color:var(--g-red)}
.${BOX} .g-name,.${STRIP} .g-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.${BOX} .g-count{opacity:.7;font-weight:400}
.${BOX} .g-hint{color:${INK2};min-width:0}
.${BOX} .g-say{color:var(--g-red)}
.${BOX} input{all:unset;box-sizing:border-box;width:220px;max-width:100%;height:32px;padding:0 12px;border-radius:8px;border:1px solid var(--g-line);color:inherit;cursor:text}
.${BOX} input:focus{border-color:currentColor}
.${BOX} input::placeholder{color:${INK2};opacity:1}
[${HOST}]{flex-direction:row !important;flex-wrap:wrap !important;justify-content:flex-start !important;align-items:flex-start !important;column-gap:24px}
[${HOST}]>#page-header{align-self:flex-start !important;margin-top:0 !important;margin-bottom:0 !important;flex:0 1 auto !important;width:auto !important;min-width:0}
.${STRIP}{position:fixed;z-index:2000;display:flex;align-items:center;gap:12px;padding:8px 24px;background:var(--g-paper);border-bottom:1px solid var(--g-line)}
.${STRIP} .g-name{flex:0 1 auto;font-weight:500}
html[${EDITING}] ${AREA}{position:relative}
html[${EDITING}] ${AREA} a{pointer-events:none}
.${PICK}{all:unset;position:absolute;z-index:1;box-sizing:border-box;border-radius:50%;overflow:hidden;cursor:pointer;display:block;-webkit-tap-highlight-color:transparent}
.${PICK}:focus-visible{outline:3px solid ${INK};outline-offset:3px}
.${PICK}::before{content:"";position:absolute;inset:0;border-radius:50%;background:#606060;opacity:0}
.${PICK}:hover::before,.${PICK}:focus-visible::before{opacity:.55}
.${PICK}[data-in="other"]::before{opacity:.4}
.${PICK}[data-in="other"]:hover::before{opacity:.6}
.${PICK}[data-in="this"]::before{background:#000;opacity:.3;box-shadow:none}
.${PICK}[data-in="this"]{box-shadow:0 0 0 4px #12a150}
.${PICK} svg{position:absolute;inset:10%;width:80%;height:80%;fill:none;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.${PICK} path{display:none}
.${PICK} .g-edge{stroke:#fff;stroke-width:6.4}
.${PICK} .g-ink{stroke:#12a150;stroke-width:4}
.${PICK}[data-in="other"] .g-edge{stroke:#5a5a5a}
.${PICK}[data-in="other"] .g-ink{stroke:#c8c8c8}
.${PICK} .g-plus{stroke:#e2e2e2;stroke-width:2.6}
.${PICK}[data-in="this"] .g-tick,.${PICK}[data-in="other"]:not(:hover) .g-tick,.${PICK}[data-in="none"]:hover .g-plus,.${PICK}[data-in="none"]:focus-visible .g-plus,.${PICK}[data-in="other"]:hover .g-plus{display:block}
`;

  let on = false; // the feature's switch
  let groups = null; // the groups as last read (or as just changed here); null: not read yet
  let page = null; // the "All subscriptions" page, while it is showing
  let editing = ''; // the id of the group in edit mode
  let asking = ''; // what is asked in place: 'new', 'rename', 'delete' or nothing

  const groupOf = (id) => (groups && groups.list.find((g) => g.id === id)) || null;
  const channels = (n) => `${n} ${n === 1 ? 'channel' : 'channels'}`;

  // ---- the parts on the page ----

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  // A button that answers only a real click (a key press on it counts as one), not one
  // that a script on the page made.
  function button(text, className, fn) {
    const el = make('button', className, text);
    el.type = 'button';
    el.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.isTrusted) fn(el);
    });
    return el;
  }

  // A field for a name with its two buttons.
  function nameForm(label, okText, ok, cancel) {
    const form = make('div', 'g-row');
    const input = make('input');
    input.type = 'text';
    input.maxLength = YTC.GROUP_NAME_MAX;
    input.placeholder = label;
    input.setAttribute('aria-label', label);
    input.autocomplete = 'off';
    const enter = () => ok(input.value);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || !event.isTrusted) return;
      event.preventDefault();
      enter();
    });
    form.append(input, button(okText, 'g-main', enter), button('Cancel', '', cancel));
    return { form, input };
  }

  let ui = null;
  const chips = new Map(); // a group's id -> its button

  function build() {
    const box = make('div', BOX);
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Subscription groups');
    // YouTube has keys of its own ("/", "k"...): what is typed here is not for them.
    for (const type of ['keydown', 'keyup', 'keypress']) box.addEventListener(type, (event) => event.stopPropagation());

    const list = make('div', 'g-row');
    const add = button('+ New group', '', () => ask('new'));
    const fresh = nameForm('Name of the new group', 'Create', create, () => ask('', add));
    list.append(add, fresh.form);

    const tools = make('div', 'g-row');
    const hint = make('span', 'g-hint');
    const rename = button('Rename', '', () => ask('rename'));
    const remove = button('Delete', '', () => ask('delete'));
    const done = button('Done', 'g-main', () => edit(''));
    const named = nameForm('New name of the group', 'Save', doRename, () => ask('', rename));
    const sure = make('div', 'g-row');
    const question = make('span', 'g-name');
    const no = button('No', '', () => ask('', remove));
    sure.append(question, button('Yes', 'g-red', doDelete), no);
    tools.append(done, rename, remove, named.form, sure, hint);

    const say = make('div', 'g-say');
    say.setAttribute('role', 'status');
    box.append(list, tools, say);

    // In edit mode, once the buttons above have been scrolled away: a strip under YouTube's
    // top bar that says which group is being changed, with "Done" in reach.
    const strip = make('div', STRIP);
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', 'Group being edited');
    const stripName = make('span', 'g-name');
    strip.append(stripName, button('Done', 'g-main', () => edit('')));
    strip.hidden = true;

    ui = { box, list, add, fresh, tools, hint, rename, remove, done, named, sure, question, no, say, strip, stripName };
  }

  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const setAttr = (el, name, value) => { if (el.getAttribute(name) !== value) el.setAttribute(name, value); };

  // Every part is made once and only changed where something differs: what the user is
  // typing, and where the keyboard is, stay as they are when the groups change.
  function draw() {
    if (!ui || !groups) return;
    const { list } = groups;
    for (const [id, chip] of chips) {
      if (groupOf(id)) continue;
      chip.el.remove();
      chips.delete(id);
    }
    let before = ui.list.firstElementChild;
    for (const g of list) {
      let chip = chips.get(g.id);
      if (!chip) {
        const { id } = g;
        const el = button('', '', () => edit(editing === id ? '' : id));
        chip = { el, name: make('span', 'g-name'), count: make('span', 'g-count') };
        el.append(chip.name, chip.count);
        chips.set(id, chip);
      }
      setText(chip.name, g.name);
      setText(chip.count, String(g.channels.length));
      setAttr(chip.el, 'aria-pressed', String(editing === g.id));
      setAttr(chip.el, 'aria-label', `Edit group ${g.name}, ${channels(g.channels.length)}`);
      setAttr(chip.el, 'title', editing === g.id ? 'Click to finish' : `Edit "${g.name}"`);
      if (chip.el === before) before = before.nextElementSibling;
      else ui.list.insertBefore(chip.el, before);
    }
    const full = list.length >= YTC.GROUPS_MAX;
    ui.add.hidden = asking === 'new';
    ui.add.disabled = full;
    setAttr(ui.add, 'title', full ? `${YTC.GROUPS_MAX} groups is the most there can be` : 'Make a group of channels');
    ui.fresh.form.hidden = asking !== 'new';

    const g = groupOf(editing);
    ui.tools.hidden = !g;
    ui.rename.hidden = ui.remove.hidden = ui.done.hidden = asking === 'rename' || asking === 'delete';
    ui.hint.hidden = ui.done.hidden;
    ui.named.form.hidden = asking !== 'rename';
    ui.sure.hidden = asking !== 'delete';
    if (g) {
      setText(ui.hint, `Click the channels' pictures to add them to "${g.name}" or take them out.`);
      setText(ui.question, `Delete "${g.name}"?`);
      setText(ui.stripName, `Editing "${g.name}" (${channels(g.channels.length)})`);
    }
  }

  const say = (text) => { if (ui) setText(ui.say, text); };

  // ---- the user's actions ----

  function ask(what, focus) {
    asking = what;
    say('');
    if (what === 'new') ui.fresh.input.value = '';
    if (what === 'rename') ui.named.input.value = (groupOf(editing) || { name: '' }).name;
    draw();
    const to = { new: ui.fresh.input, rename: ui.named.input, delete: ui.no }[what] || focus;
    if (to) to.focus();
    if (what === 'rename') ui.named.input.select();
  }

  function edit(id) {
    const before = editing;
    const at = document.activeElement;
    const ours = !!at && !!at.closest(`.${BOX} .g-row,.${STRIP},.${PICK}`);
    editing = groupOf(id) ? id : '';
    asking = '';
    say('');
    root.toggleAttribute(EDITING, !!editing);
    draw();
    marks();
    strip();
    // (the button that was pressed is gone now: keep the keyboard near it)
    if (!editing && ours && chips.has(before)) chips.get(before).el.focus({ preventScroll: true });
  }

  // Every change is shown at once and then stored. While changes are on their way the
  // stored groups are older than what is shown, so they are read again after the last one.
  let under = 0; // changes being stored
  async function change(fn) {
    const shown = structuredClone(groups);
    if (!fn(shown)) return false;
    groups = shown;
    under += 1;
    let stored = null;
    try {
      stored = await YTC.changeGroups((g) => (fn(g) ? g : null));
    } catch {
      // the extension was updated or switched off while this page was open, or no room
    }
    under -= 1;
    if (!under) await reread();
    if (!stored) say('This could not be saved. Reload the page and try again.');
    return stored;
  }

  async function reread() {
    try {
      const now = await YTC.loadGroups();
      if (!under) take(now);
    } catch (error) {
      if (!groups) console.error('YT Customizer (groups):', error);
    }
  }

  // The groups as they are stored now, from here or from another tab.
  function take(now) {
    groups = now;
    if (editing && !groupOf(editing)) edit('');
    sync();
  }

  // A name that can be used, or nothing (and the user is told why).
  function goodName(typed, own) {
    const name = YTC.groupName(typed);
    if (!name) say('Type a name first.');
    else if (groups.list.some((g) => g.id !== own && g.name.toLowerCase() === name.toLowerCase())) say('There is a group with this name already.');
    else return name;
    return '';
  }

  function create(typed) {
    const name = goodName(typed, '');
    if (!name) return;
    const id = YTC.newGroupId();
    change((g) => g.list.length < YTC.GROUPS_MAX && g.list.push({ id, name, channels: [] }));
    edit(id);
    if (chips.has(id)) chips.get(id).el.focus();
  }

  function doRename(typed) {
    const id = editing;
    const name = goodName(typed, id);
    if (!name) return;
    change((now) => {
      const g = now.list.find((x) => x.id === id);
      if (g) g.name = name;
      return !!g;
    });
    ask('', ui.rename);
    marks();
  }

  function doDelete() {
    const id = editing;
    change((now) => {
      const at = now.list.findIndex((x) => x.id === id);
      if (at >= 0) now.list.splice(at, 1);
      return at >= 0;
    });
    edit('');
    ui.add.focus();
  }

  // ---- the channels' pictures ----

  const idOf = (card) => {
    const id = card.getAttribute('ytc-channel') || '';
    return CHANNEL_ID.test(id) ? id : '';
  };
  const nameOf = (card) => {
    const el = card.querySelector('#channel-title #text') || card.querySelector('#channel-title');
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  };
  function handleOf(card) {
    for (const link of card.querySelectorAll('a.channel-link')) {
      const m = /^(?:https:\/\/www\.youtube\.com)?\/(@[^/?#]+)/.exec(link.getAttribute('href') || '');
      if (!m) continue;
      try { return decodeURIComponent(m[1]).toLowerCase(); } catch { return m[1].toLowerCase(); }
    }
    return '';
  }

  function toggle(card) {
    const id = idOf(card);
    const group = groupOf(editing);
    if (!id || !group) return;
    const into = group.id;
    const adding = !group.channels.some((c) => c.id === id);
    const channel = { id, handle: handleOf(card), name: nameOf(card) };
    say('');
    change((now) => {
      const g = now.list.find((x) => x.id === into);
      if (!g) return false;
      g.channels = g.channels.filter((c) => c.id !== id);
      if (adding) g.channels.push(channel);
      return true;
    }).then((stored) => {
      const g = stored && adding && stored.list.find((x) => x.id === into);
      if (g && !g.channels.some((c) => c.id === id)) say('This group is full.');
    });
    draw();
    marks();
  }

  const SVG = 'http://www.w3.org/2000/svg';
  function pickButton(card) {
    const el = button('', PICK, () => toggle(card));
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const [className, d] of [['g-tick g-edge', 'M4.5 12.8l5 5L19.5 7'], ['g-tick g-ink', 'M4.5 12.8l5 5L19.5 7'], ['g-plus', 'M12 5v14M5 12h14']]) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('class', className);
      path.setAttribute('d', d);
      svg.append(path);
    }
    el.append(svg);
    return el;
  }

  // In which groups each channel is: channel id -> names (all but the one being edited).
  let inThis = new Set();
  let inOthers = new Map();
  function sortOut() {
    inThis = new Set();
    inOthers = new Map();
    for (const g of groups.list) {
      for (const c of g.channels) {
        if (g.id === editing) inThis.add(c.id);
        else if (inOthers.has(c.id)) inOthers.get(c.id).push(g.name);
        else inOthers.set(c.id, [g.name]);
      }
    }
  }

  const picks = new WeakMap(); // a card -> the button over its picture

  function mark(card, groupName) {
    const area = card.querySelector('#avatar-section');
    const id = idOf(card);
    let pick = picks.get(card);
    if (!area || !id) {
      if (pick) pick.remove();
      return;
    }
    if (!pick) {
      pick = pickButton(card);
      picks.set(card, pick);
    }
    if (pick.parentNode !== area) area.append(pick);
    const others = inOthers.get(id);
    const here = inThis.has(id);
    const name = nameOf(card) || 'this channel';
    setAttr(pick, 'data-in', here ? 'this' : others ? 'other' : 'none');
    setAttr(pick, 'aria-pressed', String(here));
    const also = others ? ` (${here ? 'also ' : ''}in ${others.join(', ')})` : '';
    setAttr(pick, 'aria-label', `${name} in ${groupName}${also}`);
    setAttr(pick, 'title', `${here ? `Take out of "${groupName}"` : `Add to "${groupName}"`}${others ? `\n${here ? 'Also in' : 'Already in'}: ${others.join(', ')}` : ''}`);
  }

  // Exactly over the picture, wherever the layout has it in its part of the card. All are
  // measured first and moved after, so that the browser works out the layout only once.
  function fit(cards) {
    const jobs = [];
    for (const card of cards) {
      const pick = picks.get(card);
      const area = pick && pick.parentNode;
      const face = area && (area.querySelector('#avatar img') || area.querySelector('#avatar'));
      if (!face) continue;
      let r = face.getBoundingClientRect();
      if (!r.width) r = area.querySelector('#avatar').getBoundingClientRect(); // the picture is not loaded yet
      const a = area.getBoundingClientRect();
      if (!r.width) continue;
      jobs.push([pick, `left:${Math.round(r.left - a.left)}px;top:${Math.round(r.top - a.top)}px;width:${Math.round(r.width)}px;height:${Math.round(r.height)}px`]);
    }
    for (const [pick, css] of jobs) {
      if (pick.dataset.at === css) continue;
      pick.dataset.at = css;
      pick.style.cssText = css;
    }
  }

  function marks() {
    const group = groupOf(editing);
    if (!page || !group) {
      for (const el of document.querySelectorAll(`.${PICK}`)) el.remove();
      return;
    }
    sortOut();
    const cards = page.querySelectorAll(CARD);
    for (const card of cards) mark(card, group.name);
    fit(cards);
    checkIds();
  }

  // Cards, but none of them says which channel it is: YouTube changed its data. Say so.
  const NO_IDS = 'YouTube changed this page, so channels cannot be picked at the moment.';
  let idsTimer = 0;
  function checkIds() {
    clearTimeout(idsTimer);
    const broken = () => page && editing && page.querySelector(CARD) && !page.querySelector(`${CARD}[ytc-channel]`);
    if (broken()) idsTimer = setTimeout(() => { if (broken()) say(NO_IDS); }, 3000);
    else if (ui && ui.say.textContent === NO_IDS) say('');
  }

  // ---- the strip under the top bar ----

  let away = false; // our buttons are scrolled out of sight
  const sight = new IntersectionObserver((entries) => {
    away = !entries[entries.length - 1].isIntersecting;
    strip();
  }, { rootMargin: '-56px 0px 0px 0px' });

  function strip() {
    if (!ui) return;
    const show = !!page && !!editing && away;
    if (show) {
      const r = page.getBoundingClientRect();
      const bar = document.querySelector('ytd-masthead');
      const css = `left:${Math.round(r.left)}px;width:${Math.round(r.width)}px;top:${Math.max(0, Math.round(bar ? bar.getBoundingClientRect().bottom : 56))}px`;
      if (ui.strip.style.cssText !== css) ui.strip.style.cssText = css;
      if (!ui.strip.isConnected) document.body.append(ui.strip);
    }
    if (ui.strip.hidden === show) ui.strip.hidden = !show;
  }

  // The window, or YouTube's side panel, changed the room there is.
  const sizes = new ResizeObserver(() => {
    if (!editing || !page) return;
    fit(page.querySelectorAll(CARD));
    strip();
  });

  // ---- putting it all in its place ----

  let pageSince = 0;
  const showing = (el) => !!el && el.getClientRects().length > 0;

  // Beside the heading. Where YouTube has no such row (any more), above the list.
  function place() {
    const row = page.querySelector('#page-header-container');
    const heading = page.querySelector('yt-page-header-renderer');
    if (showing(row)) {
      if (!row.hasAttribute(HOST)) row.setAttribute(HOST, '');
      if (ui.box.parentNode !== row) row.append(ui.box);
    } else if (showing(heading)) {
      if (heading.nextElementSibling !== ui.box) heading.after(ui.box);
    } else {
      const list = page.querySelector('ytd-section-list-renderer');
      // (the heading can come after the list: give it a moment)
      if (performance.now() - pageSince < 2000) later(500);
      else if (list && list.previousElementSibling !== ui.box) list.before(ui.box);
    }
  }

  function clear() {
    editing = '';
    asking = '';
    root.removeAttribute(EDITING);
    for (const el of document.querySelectorAll(`.${BOX},.${STRIP},.${PICK}`)) el.remove();
    for (const el of document.querySelectorAll(`[${HOST}]`)) el.removeAttribute(HOST);
  }

  const observer = new MutationObserver((records) => {
    // A card that is about another channel now gets its right mark before it is drawn.
    const group = groupOf(editing);
    if (group) for (const { type, target } of records) if (type === 'attributes') mark(target, group.name);
    later(60);
  });

  let timer = 0;
  let timerAt = 0;
  function later(ms) {
    const at = performance.now() + ms;
    if (timer && timerAt <= at) return;
    clearTimeout(timer);
    timerAt = at;
    timer = setTimeout(() => {
      timer = 0;
      sync();
    }, ms);
  }

  let tries = 0;
  let watchedBox = false; // sight has our buttons
  function sync() {
    const here = on && !!groups && /^\/feed\/channels\/?$/.test(location.pathname);
    const now = here ? document.querySelector(`${PAGE}:not([hidden])`) : null;
    if (now !== page) {
      observer.disconnect();
      sizes.disconnect();
      sight.disconnect();
      watchedBox = false;
      away = false;
      clear();
      page = now;
      pageSince = performance.now();
      if (page) {
        observer.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['ytc-channel'] });
        sizes.observe(page);
      }
    }
    if (!page) {
      if (!on) document.getElementById(STYLE)?.remove();
      if (here && tries < 20) { // (the page comes a moment after its address)
        tries += 1;
        later(500);
      }
      return;
    }
    tries = 0;
    if (!document.getElementById(STYLE)) {
      const style = make('style');
      style.id = STYLE;
      style.textContent = CSS;
      root.append(style);
    }
    if (!ui) build();
    // One of each only: any other is from a copy of this script that the extension left behind.
    for (const el of document.querySelectorAll(`.${BOX},.${STRIP}`)) if (el !== ui.box && el !== ui.strip) el.remove();
    draw();
    place();
    if (ui.box.isConnected && !watchedBox) {
      watchedBox = true;
      sight.observe(ui.box);
    }
    if (editing) marks();
  }

  // Escape: first closes what is being asked, then ends edit mode. Not while it is meant
  // for something of YouTube's (its search box, an open menu or dialog).
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !event.isTrusted || event.isComposing || !page || (!editing && !asking)) return;
    const at = event.target instanceof Element ? event.target : null;
    const ours = !!at && !!at.closest(`.${BOX},.${STRIP},.${PICK}`);
    if (!ours) {
      if (at && at.closest('input,textarea,[contenteditable="true"]')) return;
      if (Array.from(document.querySelectorAll('ytd-popup-container>*')).some(showing)) return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (asking) ask('', { new: ui.add, rename: ui.rename, delete: ui.remove }[asking]);
    else edit('');
  }, true);

  async function apply(settings) {
    on = settings.groups.on;
    if (on && !groups) await reread();
    tries = 0;
    sync();
  }

  YTC.load().then(apply);
  YTC.onChange(apply);
  YTC.onGroupsChange((now) => { if (!under && groups) take(now); });
  for (const type of ['yt-navigate-finish', 'yt-page-data-updated']) {
    document.addEventListener(type, () => {
      tries = 0;
      sync();
    });
  }
})();
