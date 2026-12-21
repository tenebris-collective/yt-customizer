// The small model page on the website: a slider for videos per row, two switches, and two
// preset buttons that work like the extension's (one press puts the preset on, a second
// press on the same button goes back to how it was). Nothing is stored or sent.
(() => {
  const demo = document.getElementById('demo');
  const grid = document.getElementById('demo-grid');
  const perRow = document.getElementById('per-row');
  const perRowOut = document.getElementById('per-row-out');
  const shorts = document.getElementById('show-shorts');
  const tidy = document.getElementById('tidy-side');
  const presetButtons = [...demo.querySelectorAll('.preset')];
  if (!demo || !grid || !perRow || !shorts || !tidy) return;

  // A phone has room for fewer videos in a row.
  const narrow = window.matchMedia('(max-width: 40rem)').matches;
  const PRESETS = {
    focus: { cols: narrow ? 2 : 4, shorts: false, tidy: true },
    normal: { cols: narrow ? 3 : 6, shorts: true, tidy: false },
  };
  if (narrow) {
    perRow.min = '1';
    perRow.max = '4';
    perRow.value = '2';
  }

  for (let i = 0; i < 40; i++) {
    const tile = document.createElement('span');
    tile.append(document.createElement('b'), document.createElement('i'), document.createElement('i')); // picture, two title lines
    grid.appendChild(tile);
  }

  let active = null; // the preset that is on
  let before = null; // how it was before that preset was pressed

  const read = () => ({ cols: Number(perRow.value), shorts: shorts.checked, tidy: tidy.checked });

  function show(state) {
    perRow.value = String(state.cols);
    shorts.checked = state.shorts;
    tidy.checked = state.tidy;
    perRowOut.textContent = perRow.value;
    demo.style.setProperty('--cols', perRow.value);
    demo.classList.toggle('no-shorts', !state.shorts);
    demo.classList.toggle('tidy', state.tidy);
    for (const button of presetButtons) button.setAttribute('aria-pressed', String(button.dataset.preset === active));
  }

  // A change by hand ends the preset, as in the extension.
  function byHand() {
    active = null;
    before = null;
    show(read());
  }
  perRow.addEventListener('input', byHand);
  shorts.addEventListener('change', byHand);
  tidy.addEventListener('change', byHand);

  for (const button of presetButtons) {
    button.addEventListener('click', () => {
      const name = button.dataset.preset;
      if (active === name) {
        active = null;
        show(before || read());
        before = null;
        return;
      }
      if (!active) before = read();
      active = name;
      show(PRESETS[name]);
    });
  }

  show(read());
})();
