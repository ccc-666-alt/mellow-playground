// ───────────────────────────── ui ─────────────────────────────
const HINTS = {
  grab: '<b>Grab</b> any part and pull — lift Mellow to see it dangle',
  squash: '<b>Squash</b> — press and hold, drag down for more',
  stretch: '<b>Stretch</b> — pull Mellow like taffy',
  poke: '<b>Poke</b> — tap Mellow, or drag across',
  bounce: '<b>Bounce</b> — hold to wind up, release to jump',
  reset: 'Back to calm',
};
const hello = { t: 0, shown: false };

function updateUI() {
  const seg = $('#mode');
  seg.dataset.mode = state.mode;
  for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.mode === state.mode));
  for (const b of document.querySelectorAll('.mood')) b.setAttribute('aria-checked', String(b.dataset.emotion === state.emotion));
  for (const b of document.querySelectorAll('.tool')) b.setAttribute('aria-pressed', String(b.dataset.tool === state.tool));
  $('#hint').innerHTML = HINTS[state.tool];
}
function setMode(mode) {
  if (mode === state.mode) return;
  state.mode = mode;
  PH.bubble.target = mode === 'bubble' ? 1 : 0;
  PH.sy.kick(1.3);
  PH.headOffV.y += 0.8;
  PH.shake = 0.7;
  reacts.jolt = Math.max(reacts.jolt, 0.55);
  updateUI();
}
function setTool(name) {
  if (name === 'reset') { resetAll(); return; }
  state.tool = name;
  updateUI();
}
function resetAll() {
  for (const p of pointers.values()) { if (p.press) p.press.def.held = false; if (p.mode === 'grab' || p.mode === 'stretch') { const g = grabs.find((x) => x.id === p.id); if (g) endGrab(g); } }
  pointers.clear();
  state.mode = 'box'; state.tool = 'grab'; state.emotion = null;
  PH.bubble.target = 0;
  resetPhysics(0);
  resetCamera();
  blink.force = 0.2;
  updateCursor();
  updateUI();
}
function cancelHello() {
  if (hello.t <= 0) return;
  hello.t = 0;
  if (hello.shown && state.emotion === 'happy') setEmotion(null);
}

$('#mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { cancelHello(); setMode(b.dataset.mode); } });
$('#moods').addEventListener('click', (e) => { const b = e.target.closest('.mood'); if (b) { cancelHello(); setEmotion(b.dataset.emotion); } });
$('#tools').addEventListener('click', (e) => { const b = e.target.closest('.tool'); if (b) { cancelHello(); setTool(b.dataset.tool); } });
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  const map = { 1: 'grab', 2: 'squash', 3: 'stretch', 4: 'poke', 5: 'bounce', 6: 'reset', r: 'reset' };
  if (map[k]) { cancelHello(); setTool(map[k]); }
  else if (k === 'b') { cancelHello(); setMode(state.mode === 'box' ? 'bubble' : 'box'); }
  else if (k === 'escape') { cancelHello(); setEmotion(null); }
  else if (k === ' ') {
    e.preventDefault();
    if (PH.root.grounded && grabs.length === 0) {
      cancelHello();
      PH.root.v.y = 6.2; PH.root.grounded = false; PH.root.p.y = Math.max(PH.root.p.y, 0.01);
      PH.sy.kick(2.6); PH.jump = 1; reacts.jolt = Math.max(reacts.jolt, 0.5);
    }
  }
});
