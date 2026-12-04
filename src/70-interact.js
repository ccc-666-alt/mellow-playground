// ───────────────────────────── interaction ─────────────────────────────
const cam = { az: 0.44, el: 0.13, azT: 0.44, elT: 0.13, zoom: 1, zoomT: 1, lift: 0, grabLift: 0, fit: 9, target: V3(0, 1.7, 0) };
const CAM_HOME = { az: 0.44, el: 0.13, zoom: 1 };
const camForward = V3();
const raycaster = new THREE.Raycaster();
const pointers = new Map();
const pointer = { nx: 0, ny: 0, active: false, last: -99, hover: false, hoverAt: 0 };
const _g1 = V3(), _g2 = V3(), _g3 = V3(), _g4 = V3(), _g5 = V3(), _pm = new THREE.Matrix4();

function fitCamera() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  const tv = Math.tan(camera.fov * Math.PI / 360);
  const needH = w < 820 ? 6.1 : 5.0, needW = w < 820 ? 3.1 : 3.7;
  cam.fit = Math.max(needH / (2 * tv), needW / (2 * tv * camera.aspect));
  PH.stageW = clamp(0.62 * cam.fit * tv * camera.aspect, 0.9, 2.3);   // how far Mellow can be dragged sideways and stay in frame
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
function updateCamera(dt) {
  const R = PH.root.p;
  cam.az = damp(cam.az, cam.azT, 10, dt);
  cam.el = damp(cam.el, cam.elT, 10, dt);
  cam.zoom = damp(cam.zoom, cam.zoomT, 10, dt);
  // while Mellow is held the camera stays put, so the held point tracks the pointer on screen
  if (grabs.length === 0) {
    cam.lift = damp(cam.lift, R.y, 6, dt);
    _g1.set(R.x * 0.4, 1.7 + cam.lift * 0.75, R.z * 0.4);
    cam.target.x = damp(cam.target.x, _g1.x, 6, dt);
    cam.target.y = damp(cam.target.y, _g1.y, 6, dt);
    cam.target.z = damp(cam.target.z, _g1.z, 6, dt);
  }
  cam.grabLift = damp(cam.grabLift, grabs.length ? Math.max(0, R.y - 0.2) : 0, 8, dt);
  const d = cam.fit * cam.zoom * (1 + 0.2 * cam.lift + 0.14 * cam.grabLift), ce = Math.cos(cam.el);   // pull back a little when airborne
  camera.position.set(cam.target.x + Math.sin(cam.az) * ce * d, cam.target.y + Math.sin(cam.el) * d, cam.target.z + Math.cos(cam.az) * ce * d);
  camera.lookAt(cam.target);
  camera.updateMatrixWorld();
  camera.getWorldDirection(camForward);
}
function resetCamera() { cam.azT = CAM_HOME.az; cam.elT = CAM_HOME.el; cam.zoomT = CAM_HOME.zoom; }

// little expanding rings: poke impacts and landing puffs
const FX = (() => {
  const geo = new THREE.RingGeometry(0.8, 1.0, 48);
  const pool = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x2a2d3a, transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide }));
    m.visible = false; m.renderOrder = 20; m.frustumCulled = false;
    scene.add(m);
    pool.push({ m, t: 0, dur: 1, s0: 0, s1: 1, op: 0, flat: false });
  }
  let k = 0;
  function spawn(pos, s0, s1, dur, op, flat) {
    const r = pool[k++ % pool.length];
    r.t = 0; r.dur = dur; r.s0 = s0; r.s1 = s1; r.op = op; r.flat = flat;
    r.m.position.copy(pos);
    r.m.visible = true;
  }
  function update(dt) {
    for (const r of pool) {
      if (!r.m.visible) continue;
      r.t += dt;
      const u = r.t / r.dur;
      if (u >= 1) { r.m.visible = false; continue; }
      r.m.scale.setScalar(lerp(r.s0, r.s1, 1 - Math.pow(1 - u, 3)));
      r.m.material.opacity = r.op * (1 - u);
      if (r.flat) r.m.rotation.set(-Math.PI / 2, 0, 0); else r.m.quaternion.copy(camera.quaternion);
    }
  }
  return { spawn, update };
})();

function setRay(nx, ny) { raycaster.setFromCamera({ x: nx, y: ny }, camera); return raycaster.ray; }

// CPU ray pick against the deformed character (same warp as the vertex shader).
function pick(ray) {
  const R = PH.root.p;
  const ox = ray.origin.x - R.x, oy = ray.origin.y - R.y, oz = ray.origin.z - R.z;
  const dx = ray.direction.x, dy = ray.direction.y, dz = ray.direction.z;
  let bestT = Infinity, best = null;
  for (const e of PICK) {
    const geo = e.mesh.geometry, pos = geo.attributes.position.array, index = geo.index.array, n = pos.length / 3;
    if (!e.cache || e.cache.length !== n * 3) e.cache = new Float32Array(n * 3);
    _pm.multiplyMatrices(e.part.matrix, e.mesh.matrix);
    const m = _pm.elements, bs = geo.boundingSphere, bc = bs.center;
    deformXYZ(m[0] * bc.x + m[4] * bc.y + m[8] * bc.z + m[12], m[1] * bc.x + m[5] * bc.y + m[9] * bc.z + m[13], m[2] * bc.x + m[6] * bc.y + m[10] * bc.z + m[14]);
    const px = _dx - ox, py = _dy - oy, pz = _dz - oz;
    const tca = px * dx + py * dy + pz * dz, d2 = px * px + py * py + pz * pz - tca * tca, rr = bs.radius * 1.5 + 1.3;
    if (d2 > rr * rr) continue;
    const out = e.cache;
    for (let i = 0, k = 0; i < n; i++, k += 3) {
      const x = pos[k], y = pos[k + 1], z = pos[k + 2];
      deformXYZ(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
      out[k] = _dx; out[k + 1] = _dy; out[k + 2] = _dz;
    }
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
      const ax = out[a], ay = out[a + 1], az = out[a + 2];
      const e1x = out[b] - ax, e1y = out[b + 1] - ay, e1z = out[b + 2] - az;
      const e2x = out[c] - ax, e2y = out[c + 1] - ay, e2z = out[c + 2] - az;
      const qx = dy * e2z - dz * e2y, qy = dz * e2x - dx * e2z, qz = dx * e2y - dy * e2x;
      const det = e1x * qx + e1y * qy + e1z * qz;
      if (det < 1e-9) continue;
      const tx = ox - ax, ty = oy - ay, tz = oz - az;
      const u = (tx * qx + ty * qy + tz * qz) / det;
      if (u < 0 || u > 1) continue;
      const sx = ty * e1z - tz * e1y, sy = tz * e1x - tx * e1z, sz = tx * e1y - ty * e1x;
      const v = (dx * sx + dy * sy + dz * sz) / det;
      if (v < 0 || u + v > 1) continue;
      const tt = (e2x * sx + e2y * sy + e2z * sz) / det;
      if (tt > 0.01 && tt < bestT) { bestT = tt; best = { e, tri: t, u, v }; }
    }
  }
  if (!best) return null;
  const e = best.e, geo = e.mesh.geometry, pos = geo.attributes.position.array, index = geo.index.array, out = e.cache;
  const a = index[best.tri] * 3, b = index[best.tri + 1] * 3, c = index[best.tri + 2] * 3, w0 = 1 - best.u - best.v;
  const local = V3(pos[a] * w0 + pos[b] * best.u + pos[c] * best.v, pos[a + 1] * w0 + pos[b + 1] * best.u + pos[c + 1] * best.v, pos[a + 2] * w0 + pos[b + 2] * best.u + pos[c + 2] * best.v);
  const cs = V3(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT);
  const normal = V3().crossVectors(V3(out[b] - out[a], out[b + 1] - out[a + 1], out[b + 2] - out[a + 2]), V3(out[c] - out[a], out[c + 1] - out[a + 1], out[c + 2] - out[a + 2])).normalize();
  return { entry: e, local, cs, normal, world: cs.clone().add(R) };
}

// ── grab / stretch ──
function startGrab(id, hit, kind) {
  const e = hit.entry;
  const anchor = { part: e.part, p0: hit.local.clone() };
  const isStretch = kind === 'stretch';
  const limb = e.kind === 'arm' ? PH.arms[e.limb] : e.kind === 'leg' ? PH.legs[e.limb] : null;
  const isHead = e.kind === 'head';
  const def = allocDef(anchor, isStretch ? 1.55 : isHead ? 0.95 : e.kind === 'torso' ? 0.8 : 0.42, 3.2, 0.3);
  if (!def) return false;
  def.held = true;
  grabs.push({
    id, kind, anchor, limb, seg: e.seg || 0, isHead, def,
    plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camForward.clone().negate(), hit.world),
    target: hit.world.clone(), prevT: hit.world.clone(), tvel: V3(), offset: V3(), offV: V3(), force: V3(),
    rootK: isStretch ? 0.1 : isHead ? 1.0 : e.kind === 'torso' ? 1.0 : 0.9,
    limit: isStretch ? 2.0 : isHead ? 0.4 : e.kind === 'torso' ? 0.4 : 0.3,
  });
  reacts.touch = Math.max(reacts.touch, 0.6);
  blink.force = 0.16;
  return true;
}
function endGrab(g) {
  g.def.held = false;
  g.def.v.copy(g.offV);
  if (g.limb) { g.limb.drive = 0; g.limb.stretchT = 1; }
  const i = grabs.indexOf(g);
  if (i >= 0) grabs.splice(i, 1);
  reacts.jolt = Math.max(reacts.jolt, sat(g.offset.length() / 0.8) * 0.7);
  blink.force = 0.14;
}
function updateGrabs(dt) {
  const R = PH.root.p;
  for (const g of grabs) {
    const ptr = pointers.get(g.id);
    if (ptr) {
      const ray = setRay(ptr.nx, ptr.ny);
      if (ray.intersectPlane(g.plane, _g4)) {
        PH.shake = Math.max(PH.shake, sat(_g4.distanceTo(g.target) / dt / 9));   // shaking Mellow makes it flail
        g.target.copy(_g4);
      }
    }
    const c = anchorCS(g.anchor, _g1);                                   // where the held point sits before it is stretched
    _g2.copy(g.target).sub(R).sub(c);                                    // offset that would put it exactly under the pointer
    const len = _g2.length(), lim = g.limit;
    if (len > 1e-6) _g2.multiplyScalar(lim * Math.tanh(len / lim) / len);  // rubber: follows, then resists
    const w = 42;
    g.offV.x += (w * w * (_g2.x - g.offset.x) - 2 * w * g.offV.x) * dt;
    g.offV.y += (w * w * (_g2.y - g.offset.y) - 2 * w * g.offV.y) * dt;
    g.offV.z += (w * w * (_g2.z - g.offset.z) - 2 * w * g.offV.z) * dt;
    g.offset.addScaledVector(g.offV, dt);
    g.def.o.copy(g.offset);
    g.force.copy(g.target).sub(R).sub(c).sub(g.offset).multiplyScalar(150);
    // a held body is damped relative to the hand, so it settles instead of bouncing on the rubber band
    if (dt > 1e-5) g.tvel.lerp(_g5.subVectors(g.target, g.prevT).divideScalar(dt), 1 - Math.exp(-dt * 25));
    g.prevT.copy(g.target);
    const damp = _g5.subVectors(g.tvel, PH.root.v).multiplyScalar(26);

    if (g.kind === 'stretch') {
      tool.syAdd += clamp(g.offset.y / 2.4, -0.18, 0.6);
      tool.leanX += g.offset.x * 0.55;
      tool.leanZ += g.offset.z * 0.55;
    } else if (g.limb) {
      const isArm = g.limb.E !== undefined, s = g.limb.side;
      if (isArm) _g4.set(s * D.shX, D.shY - pose.shoulderDrop, 0).applyMatrix4(P.torso.matrix); else _g4.set(s * D.hipX, D.hipY, 0);
      const L = isArm ? D.arm1 + D.arm2 : D.leg1 + D.leg2;
      const segLen = g.seg === 0 ? (isArm ? D.arm1 : D.leg1) : L;
      _g3.copy(g.target).sub(R).sub(_g4);
      const dist = _g3.length(), over = Math.max(0, dist - segLen * 0.94);
      const stretch = 1 + 0.62 * Math.tanh(over / (segLen * 1.3));
      g.limb.stretchT = stretch;
      if (dist > 1e-6) _g3.multiplyScalar(Math.min(dist, segLen * stretch) / dist);
      _g3.add(_g4);
      const poseT = g.seg === 0 ? (isArm ? g.limb.Et : g.limb.Kt) : (isArm ? g.limb.Ht : g.limb.Ft);
      const pull = _g3.distanceTo(poseT);
      g.limb.drive = smooth(0.05, 0.45, pull);
      g.limb.driveSeg = g.seg;
      g.limb.driveT.copy(_g3);
      g.force.copy(g.target).sub(R).sub(_g4).normalize().multiplyScalar(over * 34 + pull * 5).add(damp);
    } else if (g.isHead) {
      g.force.add(damp);
      tool.headFx += g.force.x * 0.9; tool.headFy += g.force.y * 0.9; tool.headFz += g.force.z * 0.9;
      tool.headZ += -g.force.x * 0.0035; tool.headX += g.force.z * 0.0035;
      tool.leanX += g.force.x * 0.0022; tool.leanZ += g.force.z * 0.0022;
    } else {
      g.force.add(damp);
      tool.leanX += g.force.x * 0.0035; tool.leanZ += g.force.z * 0.0035;
    }
    const fl = g.force.length();
    if (fl > 260) g.force.multiplyScalar(260 / fl);
  }
}

// ── squash ──
function updatePresses(dt) {
  for (const p of pointers.values()) {
    if (p.mode !== 'squash') continue;
    const pr = p.press;
    pr.t += dt;
    const ray = setRay(p.nx, p.ny);
    if (ray.intersectPlane(pr.plane, _g1)) pr.drag.copy(_g1).sub(pr.down0);
    const S = clamp(0.24 + 0.26 * sat(pr.t / 0.9) + clamp(-pr.drag.y / 1.5, 0, 0.22), 0, 0.56);
    tool.syMul *= 1 - S;
    tool.leanX += clamp(pr.drag.x * 0.3, -0.4, 0.4);
    anchorCS(pr.anchor, pr.def.c);
    pr.def.o.copy(pr.n).multiplyScalar(-(0.05 + 0.2 * S));
  }
}

// ── bounce ──
function updateCharges(dt) {
  for (const p of pointers.values()) {
    if (p.mode !== 'bounce') continue;
    p.charge.t += dt;
    tool.syMul *= 1 - 0.4 * sat(p.charge.t / 0.85);
  }
}
function releaseBounce(p) {
  const c = sat(p.charge.t / 0.85);
  PH.root.v.y = 4.3 + 4.4 * c;
  PH.root.p.y = Math.max(PH.root.p.y, 0.01);
  PH.root.grounded = false;
  PH.sy.kick(3.2 + 2.2 * c);
  PH.jump = 1;
  reacts.jolt = Math.max(reacts.jolt, 0.6);
}

// ── poke ──
function poke(hit, ray) {
  const anchor = { part: hit.entry.part, p0: hit.local.clone() };
  const d = allocDef(anchor, 0.62, 4.2, 0.26);
  if (!d) return;
  d.v.copy(hit.normal).multiplyScalar(-8.5);
  FX.spawn(_g2.copy(hit.world).addScaledVector(camForward, -0.05), 0.07, 0.36, 0.32, 0.42, false);
  const push = _g1.copy(ray.direction);
  push.y = 0;
  if (push.lengthSq() > 1e-6) push.normalize();
  if (PH.root.grounded) { PH.root.v.addScaledVector(push, 1.5); PH.root.v.y = Math.max(PH.root.v.y, 1.9); }
  PH.sy.kick(-1.5);
  PH.leanX.kick(push.x * 2.4); PH.leanZ.kick(push.z * 2.4);
  reacts.touch = 1;
  reacts.jolt = Math.max(reacts.jolt, 0.45);
  blink.force = 0.22;
}

// ── pointer plumbing ──
function startAction(id, p, hit, ray) {
  const t = state.tool;
  if (t === 'bounce' && !hit) { p.mode = 'bounce'; p.charge = { t: 0 }; return; }   // in Bounce mode the whole stage is a launch pad
  if (t === 'grab' || t === 'stretch') { if (startGrab(id, hit, t)) p.mode = t; }
  else if (t === 'squash') {
    const anchor = { part: hit.entry.part, p0: hit.local.clone() };
    const def = allocDef(anchor, 0.7, 3.4, 0.32);
    if (!def) return;
    def.held = true;
    p.mode = 'squash';
    p.press = { anchor, def, t: 0, down0: hit.world.clone(), n: hit.normal.clone(), drag: V3(), plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camForward.clone().negate(), hit.world) };
    reacts.touch = Math.max(reacts.touch, 0.5);
  } else if (t === 'poke') {
    poke(hit, ray);
    p.mode = 'poke'; p.lastPoke = hit.world.clone(); p.lastPokeAt = performance.now();
  } else if (t === 'bounce') {
    p.mode = 'bounce'; p.charge = { t: 0 };
  }
}
function updateCursor() {
  const t = state.tool, h = pointer.hover;
  canvas.classList.toggle('is-grabbing', grabs.length > 0);
  canvas.classList.toggle('is-press', h && t === 'squash');
  canvas.classList.toggle('is-stretch', h && t === 'stretch');
  canvas.classList.toggle('is-poke', h && t === 'poke');
  canvas.classList.toggle('is-bounce', h && t === 'bounce');
}
const ndcOf = (e) => [(e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1];

function onDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  cancelHello();
  try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  const [nx, ny] = ndcOf(e);
  const p = { nx, ny, x: e.clientX, y: e.clientY, mode: 'none' };
  pointers.set(e.pointerId, p);
  pointer.nx = nx; pointer.ny = ny; pointer.active = true; pointer.last = state.time;
  const ray = setRay(nx, ny);
  const hit = pick(ray);
  const held = grabs.length >= MAX_HELD && (state.tool === 'grab' || state.tool === 'stretch');
  if (!held && (hit || state.tool === 'bounce')) startAction(e.pointerId, p, hit, ray);
  if (p.mode === 'none') p.mode = 'orbit';
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    if (a.mode === 'orbit' && b.mode === 'orbit') p.pinch = Math.hypot(a.x - b.x, a.y - b.y);
  }
  updateCursor();
}
function onMove(e) {
  const [nx, ny] = ndcOf(e);
  pointer.nx = nx; pointer.ny = ny; pointer.active = true; pointer.last = state.time;
  const p = pointers.get(e.pointerId);
  if (!p) {
    if (e.pointerType === 'mouse') {
      const now = performance.now();
      if (now - pointer.hoverAt > 70) { pointer.hoverAt = now; pointer.hover = !!pick(setRay(nx, ny)); updateCursor(); }
    }
    return;
  }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY; p.nx = nx; p.ny = ny;
  if (p.mode === 'orbit') {
    cam.azT -= dx * 0.0065;
    cam.elT = clamp(cam.elT + dy * 0.005, -0.05, 0.95);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      if (a.pinch && b.pinch) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > 1) { cam.zoomT = clamp(cam.zoomT * a.pinch / d, 0.5, 1.6); a.pinch = b.pinch = d; }
      }
    }
  } else if (p.mode === 'poke') {
    const now = performance.now();
    if (now - p.lastPokeAt > 110) {
      const ray = setRay(nx, ny), hit = pick(ray);
      if (hit && hit.world.distanceTo(p.lastPoke) > 0.16) { poke(hit, ray); p.lastPoke.copy(hit.world); p.lastPokeAt = now; }
    }
  }
}
function onUp(e) {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  pointers.delete(e.pointerId);
  if (p.mode === 'grab' || p.mode === 'stretch') { const g = grabs.find((x) => x.id === e.pointerId); if (g) endGrab(g); }
  else if (p.mode === 'squash') p.press.def.held = false;
  else if (p.mode === 'bounce') releaseBounce(p);
  for (const q of pointers.values()) q.pinch = 0;
  if (e.pointerType !== 'mouse') pointer.hover = false;
  updateCursor();
}
canvas.addEventListener('pointerdown', onDown);
canvas.addEventListener('pointermove', onMove);
canvas.addEventListener('pointerup', onUp);
canvas.addEventListener('pointercancel', onUp);
canvas.addEventListener('pointerleave', (e) => { if (!pointers.has(e.pointerId)) { pointer.active = false; pointer.hover = false; updateCursor(); } });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  cam.zoomT = clamp(cam.zoomT * Math.exp(e.deltaY * 0.0012), 0.5, 1.6);
}, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('resize', fitCamera);

function updateLook(dt) {
  if (pointer.active && state.time - pointer.last < 3.5) {
    look.tx = clamp(pointer.nx * 1.15, -1, 1); look.ty = clamp(pointer.ny * 1.15, -1, 1); look.idle = 0;
  } else {
    look.idle += dt;
    look.wander -= dt;
    if (look.wander <= 0) {
      if (Math.random() < 0.45) { look.tx = 0; look.ty = 0; } else { look.tx = rand(-0.8, 0.8); look.ty = rand(-0.5, 0.6); }
      look.wander = rand(1.0, 3.2);
    }
  }
  const e = state.emotion;
  if (e === 'sad') { look.tx *= 0.3; look.ty = -0.8; } else if (e === 'sleepy') { look.tx *= 0.3; look.ty = -0.5; }
  look.x = damp(look.x, look.tx, 9, dt);
  look.y = damp(look.y, look.ty, 9, dt);
}
