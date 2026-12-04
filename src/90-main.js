// ───────────────────────────── main ─────────────────────────────
function update(dt) {
  state.time += dt;
  PH.time = state.time;
  tool.syMul = 1; tool.syAdd = 0; tool.leanX = 0; tool.leanZ = 0; tool.twist = 0;
  tool.headX = 0; tool.headY = 0; tool.headZ = 0; tool.headFx = 0; tool.headFy = 0; tool.headFz = 0;

  // first hello: land, wave, then settle
  if (hello.t > 0) {
    hello.t -= dt;
    if (!hello.shown && hello.t < 2.7 && PH.root.grounded) { hello.shown = true; setEmotion('happy'); }
    if (hello.t <= 0) { hello.t = 0; if (hello.shown && state.emotion === 'happy') setEmotion(null); }
  }

  computePose(state.time);
  updateGrabs(dt);
  updatePresses(dt);
  updateCharges(dt);
  for (const a of PH.arms) a.stretch = damp(a.stretch, a.stretchT, 22, dt);
  for (const l of PH.legs) l.stretch = damp(l.stretch, l.stretchT, 22, dt);

  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
  for (let i = 0; i < n; i++) physSub(h);

  PH.bubble.step(dt);
  const bt = sat(PH.bubble.x);
  applyBubble(bt);
  bakeMorph(bt);

  updateRig();
  updateDeformers(dt);
  syncDeformUniforms(PH.root.p);

  // how the face reacts to what the body is going through
  let stretch = sat((warp.sy - 1) * 1.7);
  for (const d of defs) stretch = Math.max(stretch, sat(d.o.length() / 0.75));
  for (const a of PH.arms) stretch = Math.max(stretch, sat((a.stretch - 1) * 2));
  for (const l of PH.legs) stretch = Math.max(stretch, sat((l.stretch - 1) * 2));
  reacts.stretch = damp(reacts.stretch, stretch, 14, dt);
  reacts.squash = damp(reacts.squash, sat((1 - warp.sy) * 2.4), 16, dt);
  reacts.jolt = Math.max(damp(reacts.jolt, 0, 4.5, dt), sat((PH.root.a.length() - 90) / 200));
  reacts.touch = damp(reacts.touch, 0, 5, dt);
  reacts.air = PH.root.air;

  updateLook(dt);
  if (!Q.has('noFace')) { computeFace(state.time, dt); updateFaceMeshes(); }

  PH.excite = damp(PH.excite, PH.root.air * (1 - PH.jump) * sat(0.55 + PH.root.v.length() * 0.12 + PH.shake), 5, dt);
  PH.shake = damp(PH.shake, 0, 4, dt);
  FX.update(dt);

  keyLight.target.position.set(PH.root.p.x, 1.4 + PH.root.p.y, PH.root.p.z);
  keyLight.position.copy(keyLight.target.position).add(KEY_OFFSET);
  updateCamera(dt);
}

function render() {
  contact.silhouette.uniforms.uOpacity.value = lerp(1, 0.72, sat(PH.bubble.x));
  if (!Q.has('noContact')) contact.update(PH.root.p, PH.root.p.y);
  renderer.render(scene, camera);
}

let last = performance.now();
let paused = false;
function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  if (!paused) { update(dt); render(); }
  requestAnimationFrame(frame);
}

if (Q.has('noBlur')) document.documentElement.classList.add('no-blur');
fitCamera();
updateUI();
resetPhysics(2.3);          // drops in from above
hello.t = 3.9;
// compile both material variants up front so the first Box ⇄ Bubble switch never hitches
applyBubble(1);
renderer.compile(scene, camera);
applyBubble(0);
update(1 / 60);
render();
requestAnimationFrame(frame);

window.MELLOW = {
  state, PH, pose, face, cam, defs, grabs, warp, pointers, scene, P, MAT, renderer, camera, keyLight, rimLight, fillLight, hemi,
  setMode, setEmotion, setTool, reset: resetAll, cancelHello,
  setPaused(v) { paused = !!v; },
  screenOf(x, y, z) { const v = V3(x, y, z).add(PH.root.p).project(camera); return [(v.x + 1) / 2 * window.innerWidth, (1 - v.y) / 2 * window.innerHeight]; },
  partScreen(name, lx = 0, ly = 0, lz = 0) { const v = V3(lx, ly, lz).applyMatrix4(P[name].matrix); return this.screenOf(v.x, v.y, v.z); },
  advance(sec, step = 1 / 60, draw = true) { for (let t = 0; t < sec - 1e-9; t += step) update(step); if (draw) render(); },
  ready: true,
};
