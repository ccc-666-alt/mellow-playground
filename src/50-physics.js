// ───────────────────────────── physics ─────────────────────────────
// A small soft-body rig: a spring-driven root, a global squash/stretch + lean, a bobbling head
// joint, and verlet chains for the four limbs (so they dangle when lifted and swing when shaken).
const pose = {
  sy: 1, leanX: 0, leanZ: 0, twist: 0, spineX: 0, spineY: 0, spineZ: 0,
  headX: 0, headY: 0, headZ: 0, headDy: 0, shoulderDrop: 0, armStiff: 1,
  arm: [{ u: [0.38, -0.92, 0.04], f: [0.16, -0.96, 0.22] }, { u: [0.38, -0.92, 0.04], f: [0.16, -0.96, 0.22] }],
  leg: [{ x: 0.245, z: 0, lift: 0, bend: 0 }, { x: 0.245, z: 0, lift: 0, bend: 0 }],
  hand: [1, 1],
};
// per-frame accumulators written by the tools / grabs
const tool = { syMul: 1, syAdd: 0, leanX: 0, leanZ: 0, twist: 0, headX: 0, headY: 0, headZ: 0, headFx: 0, headFy: 0, headFz: 0 };
const reacts = { stretch: 0, squash: 0, jolt: 0, touch: 0, air: 0 };
const grabs = [];
const MAX_HELD = 4;

const PH = {
  g: 22,
  root: { p: V3(), v: V3(), a: V3(), grounded: true, air: 0 },
  sy: new Spring(3.1, 0.3, 1),
  leanX: new Spring(2.5, 0.34), leanZ: new Spring(2.5, 0.34), twist: new Spring(2.2, 0.4),
  spineX: new Spring(2.3, 0.62), spineY: new Spring(2.2, 0.62), spineZ: new Spring(2.3, 0.62),
  headX: new Spring(2.8, 0.42), headY: new Spring(2.6, 0.5), headZ: new Spring(2.8, 0.42),
  headOff: V3(), headOffV: V3(),
  arms: [-1, 1].map((s) => ({ side: s, E: V3(), Ep: V3(), H: V3(), Hp: V3(), Et: V3(), Ht: V3(), qU: new THREE.Quaternion(), qF: new THREE.Quaternion(), stretch: 1, stretchT: 1, drive: 0, driveSeg: 1, driveT: V3() })),
  legs: [-1, 1].map((s) => ({ side: s, K: V3(), Kp: V3(), F: V3(), Fp: V3(), Kt: V3(), Ft: V3(), qT: new THREE.Quaternion(), qS: new THREE.Quaternion(), qFoot: new THREE.Quaternion(), stretch: 1, stretchT: 1, drive: 0, driveSeg: 1, driveT: V3() })),
  bubble: new Spring(1.45, 0.62, 0),
  excite: 0, jump: 0, shake: 0, time: 0, stageW: 2.3,
  defs: [],
};

const _a = V3(), _b = V3(), _c = V3(), _d = V3(), _S = V3(), _t = V3(), _t2 = V3(), _t3 = V3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _eu = new THREE.Euler(), _m = new THREE.Matrix4();
const FWD = V3(0, 0, 1), DOWN = V3(0, -1, 0), XAXIS = V3(1, 0, 0);

function torsoMatrix(out) {
  _eu.set(PH.spineX.x, PH.spineY.x, PH.spineZ.x, 'XYZ');
  out.makeRotationFromEuler(_eu);
  const e = out.elements, w = D.waistY;
  e[12] = -e[4] * w; e[13] = w - e[5] * w; e[14] = -e[6] * w;
  return out;
}

function verlet(x, xp, target, k, c, a, ka, grav, h) {
  const d = Math.exp(-c * h), h2 = h * h;
  const vx = (x.x - xp.x) * d, vy = (x.y - xp.y) * d, vz = (x.z - xp.z) * d;
  xp.copy(x);
  x.x += vx + (k * (target.x - x.x) - a.x * ka) * h2;
  x.y += vy + (k * (target.y - x.y) - a.y * ka - grav) * h2;
  x.z += vz + (k * (target.z - x.z) - a.z * ka) * h2;
}
function floorClamp(p, r) {
  const fl = -PH.root.p.y + r;
  if (p.y < fl) p.y = fl;
}
function keepOutOfTorso(p, s) {
  const e = P.torso.matrix.elements;
  const dx = p.x, dy = p.y - D.waistY, dz = p.z;
  const lx = e[0] * dx + e[1] * dy + e[2] * dz, ly = e[4] * dx + e[5] * dy + e[6] * dz, lz = e[8] * dx + e[9] * dy + e[10] * dz;
  if (Math.abs(ly - 0.26) < 0.46 && Math.abs(lz) < 0.32 && s * lx < 0.61) {
    const push = (0.61 - s * lx) * s;
    p.x += e[0] * push; p.y += e[1] * push; p.z += e[2] * push;
  }
}

function onLand(impact) {
  PH.sy.kick(-impact * 0.42);
  PH.headOffV.y -= impact * 0.09;
  reacts.jolt = Math.max(reacts.jolt, sat(impact / 6.5));
  PH.jump = 0;
  if (impact > 2.4) FX.spawn(_a.set(PH.root.p.x, 0.012, PH.root.p.z), 0.3, 0.95 + impact * 0.07, 0.5, 0.17, true);
}

function physSub(h) {
  const R = PH.root, t = PH.time;

  // ── root: gravity, a soft tether home, the pull of every grab, soft stage walls ──
  const gr = R.grounded;
  const kh = gr ? 30 : 4, ch = gr ? 8 : 1.0;
  let ax = -kh * R.p.x - ch * R.v.x, ay = -PH.g, az = -kh * R.p.z - ch * R.v.z;
  let fx = 0, fy = 0, fz = 0;
  for (const g of grabs) {
    ax += g.force.x * g.rootK; ay += g.force.y * g.rootK; az += g.force.z * g.rootK;
    fx += g.force.x; fy += g.force.y; fz += g.force.z;
  }
  const wall = (v, lo, hi, k) => (v < lo ? (lo - v) * k : v > hi ? (hi - v) * k : 0);
  ax += wall(R.p.x, -PH.stageW, PH.stageW, 170); az += wall(R.p.z, -1.3, 1.3, 170);
  // a held Mellow is only lifted as far as the frame allows; a free jump can go higher
  ay += grabs.length ? wall(R.p.y, -1, 0.85, 160) : wall(R.p.y, -1, 1.9, 210);
  const vx0 = R.v.x, vy0 = R.v.y, vz0 = R.v.z;
  R.v.x += ax * h; R.v.y += ay * h; R.v.z += az * h;
  R.p.x += R.v.x * h; R.p.y += R.v.y * h; R.p.z += R.v.z * h;
  if (R.p.y <= 0) {
    R.p.y = 0;
    if (R.v.y < 0) {
      const impact = -R.v.y;
      if (impact > 1.5) { R.v.y = impact * 0.36; onLand(impact); } else R.v.y = 0;
    }
    R.grounded = true;
  } else R.grounded = R.p.y < 0.003 && Math.abs(R.v.y) < 0.3;
  let mx = (R.v.x - vx0) / h, my = (R.v.y - vy0) / h, mz = (R.v.z - vz0) / h;
  const ml = Math.hypot(mx, my, mz);
  if (ml > 260) { const k = 260 / ml; mx *= k; my *= k; mz *= k; }
  R.a.set(mx, my, mz);
  R.air = damp(R.air, R.p.y > 0.05 ? 1 : 0, 9, h);

  // ── whole-body squash & stretch ──
  const bub = sat(PH.bubble.x);
  PH.sy.w = TAU * lerp(3.1, 2.5, bub);
  PH.sy.z = lerp(0.3, 0.2, bub);
  let syT = pose.sy * tool.syMul + tool.syAdd;
  if (gr) syT *= 1 - clamp(-fy * 0.0032, 0, 0.3) + clamp(fy * 0.002, 0, 0.12);   // pressed down / pulled up
  PH.sy.target = syT;
  PH.sy.v -= R.a.y * 0.35 * h;
  PH.sy.step(h);
  const sy = clamp(PH.sy.x, 0.38, 1.75);
  warp.sy = sy;
  warp.sxz = 1 / Math.sqrt(sy);

  // ── lean / twist: follow-through from root acceleration ──
  PH.leanX.target = pose.leanX + tool.leanX;
  PH.leanZ.target = pose.leanZ + tool.leanZ;
  PH.leanX.v -= R.a.x * 0.9 * h;
  PH.leanZ.v -= R.a.z * 0.9 * h;
  PH.leanX.step(h); PH.leanZ.step(h);
  warp.leanX = clamp(PH.leanX.x, -1.4, 1.4);
  warp.leanZ = clamp(PH.leanZ.x, -1.4, 1.4);
  PH.twist.target = pose.twist + tool.twist;
  PH.twist.step(h);
  warp.twist = PH.twist.x;

  // ── spine + head ──
  PH.spineX.target = pose.spineX; PH.spineY.target = pose.spineY; PH.spineZ.target = pose.spineZ;
  PH.spineX.step(h); PH.spineY.step(h); PH.spineZ.step(h);
  torsoMatrix(P.torso.matrix);
  PH.headX.target = pose.headX + tool.headX; PH.headY.target = pose.headY + tool.headY; PH.headZ.target = pose.headZ + tool.headZ;
  PH.headX.step(h); PH.headY.step(h); PH.headZ.step(h);
  {
    const w = TAU * 3.3, z = 0.34, o = PH.headOff, v = PH.headOffV;
    v.x += (-w * w * o.x - 2 * z * w * v.x - R.a.x * 0.5 + tool.headFx) * h;
    v.y += (-w * w * (o.y - pose.headDy) - 2 * z * w * v.y - R.a.y * 0.5 + tool.headFy) * h;
    v.z += (-w * w * o.z - 2 * z * w * v.z - R.a.z * 0.5 + tool.headFz) * h;
    o.addScaledVector(v, h);
    // soft travel limits
    const lim = (val, vel, lo, hi) => { if (val < lo) { v[vel] += (lo - val) * 900 * h; } else if (val > hi) { v[vel] -= (val - hi) * 900 * h; } };
    lim(o.x, 'x', -0.34, 0.34); lim(o.y, 'y', -0.13, 0.3); lim(o.z, 'z', -0.34, 0.34);
  }

  // ── arms ──
  for (let i = 0; i < 2; i++) {
    const arm = PH.arms[i], s = arm.side, a = pose.arm[i];
    _S.set(s * D.shX, D.shY - pose.shoulderDrop, 0).applyMatrix4(P.torso.matrix);
    _t.set(a.u[0], a.u[1], a.u[2]).transformDirection(P.torso.matrix);
    arm.Et.copy(_S).addScaledVector(_t, D.arm1);
    _t.set(a.f[0], a.f[1], a.f[2]).transformDirection(P.torso.matrix);
    arm.Ht.copy(arm.Et).addScaledVector(_t, D.arm2);
    if (PH.excite > 0.01) {
      const e = PH.excite, ph = i * 2.4;
      arm.Et.x += s * 0.08 * e * Math.sin(t * 9.5 + ph); arm.Et.y += 0.11 * e * Math.sin(t * 12.3 + ph * 1.7);
      arm.Ht.x += s * 0.16 * e * Math.sin(t * 14.1 + ph); arm.Ht.y += 0.22 * e * Math.sin(t * 11.2 + ph * 1.3); arm.Ht.z += 0.16 * e * Math.sin(t * 8.7 + ph);
    }
    const slack = R.air * (1 - PH.jump);   // dangling when lifted; a jump keeps its pose
    let kE = lerp(560, 24, slack) * pose.armStiff, kH = lerp(500, 20, slack) * pose.armStiff;
    let tE = arm.Et, tH = arm.Ht;   // a held limb is steered towards the pointer without touching the pose target
    if (arm.drive > 0) {
      if (arm.driveSeg === 0) { tE = _t.copy(arm.Et).lerp(arm.driveT, arm.drive); kE = lerp(kE, 1500, arm.drive); }
      else {
        tH = _t.copy(arm.Ht).lerp(arm.driveT, arm.drive); kH = lerp(kH, 1500, arm.drive);
        // reaching for the pointer straightens the arm
        _t2.subVectors(arm.driveT, _S);
        const dT = _t2.length() || 1e-6;
        _t2.multiplyScalar(D.arm1 / dT).add(_S);
        tE = _t3.copy(arm.Et).lerp(_t2, arm.drive * smooth(0.55, 1.05, dT / (D.arm1 + D.arm2)));
      }
    }
    const c = lerp(9, 2.0, slack), grav = PH.g * lerp(0.3, 1, slack);
    verlet(arm.E, arm.Ep, tE, kE, c, R.a, 0.8, grav, h);
    verlet(arm.H, arm.Hp, tH, kH, c, R.a, 0.8, grav, h);
    const L1 = D.arm1 * arm.stretch, L2 = D.arm2 * arm.stretch;
    for (let it = 0; it < 2; it++) {
      _a.subVectors(arm.E, _S);
      let l = _a.length() || 1e-6;
      arm.E.copy(_S).addScaledVector(_a, L1 / l);
      _a.subVectors(arm.H, arm.E);
      l = _a.length() || 1e-6;
      arm.H.copy(arm.E).addScaledVector(_a, L2 / l);
    }
    keepOutOfTorso(arm.E, s); keepOutOfTorso(arm.H, s);
    floorClamp(arm.E, 0.11); floorClamp(arm.H, 0.11);
  }

  // ── legs ──
  for (let i = 0; i < 2; i++) {
    const leg = PH.legs[i], s = leg.side, lp = pose.leg[i];
    _S.set(s * D.hipX, D.hipY, 0);
    const L = D.leg1 + D.leg2;
    leg.Ft.set(s * lp.x, D.ankleY + lp.lift, lp.z);
    _a.set(_S.x + s * 0.03, _S.y - L * 0.955, _S.z + 0.03);
    leg.Ft.lerp(_a, R.air);
    if (PH.jump > 0.01) { leg.Ft.y += 0.17 * PH.jump; leg.Ft.z += 0.1 * PH.jump * (i ? 1 : -0.3); }
    if (PH.excite > 0.01) {
      const e = PH.excite, ph = i * Math.PI;
      leg.Ft.y += 0.2 * e * Math.max(0, Math.sin(t * 12.5 + ph));
      leg.Ft.z += 0.18 * e * Math.sin(t * 12.5 + ph + 1.2);
      leg.Ft.x += s * 0.06 * e;
    }
    const slack = R.air * (1 - PH.jump);
    let kF = lerp(1300, 34, slack), kK = lerp(900, 30, slack);
    let tK = leg.Kt, tF = leg.Ft;
    if (leg.drive > 0) {
      if (leg.driveSeg === 0) { tK = _t.copy(leg.Kt).lerp(leg.driveT, leg.drive); kK = lerp(kK, 1500, leg.drive); }
      else {
        tF = _t.copy(leg.Ft).lerp(leg.driveT, leg.drive); kF = lerp(kF, 1500, leg.drive);
        _t2.subVectors(leg.driveT, _S);
        const dT = _t2.length() || 1e-6;
        _t2.multiplyScalar(D.leg1 / dT).add(_S);
        tK = _t3.copy(leg.Kt).lerp(_t2, leg.drive * smooth(0.6, 1.05, dT / (D.leg1 + D.leg2)));
      }
    }
    const c = lerp(12, 2.2, slack), grav = PH.g * slack;
    verlet(leg.K, leg.Kp, tK, kK, c, R.a, 0.7, grav, h);
    verlet(leg.F, leg.Fp, tF, kF, c, R.a, 0.7, grav, h);
    const L1 = D.leg1 * leg.stretch, L2 = D.leg2 * leg.stretch;
    for (let it = 0; it < 3; it++) {
      _a.subVectors(leg.K, _S);
      let l = _a.length() || 1e-6;
      leg.K.copy(_S).addScaledVector(_a, L1 / l);
      _a.subVectors(leg.F, leg.K);
      l = _a.length() || 1e-6;
      leg.F.copy(leg.K).addScaledVector(_a, L2 / l);
    }
    floorClamp(leg.K, 0.13); floorClamp(leg.F, D.ankleY);
    // knee aim for the next step: straight ahead, bending as the leg shortens
    _b.addVectors(_S, leg.F).multiplyScalar(0.5);
    const d = _S.distanceTo(leg.F), half = L * leg.stretch / 2;
    const bend = Math.sqrt(Math.max(0, half * half - d * d / 4)) * (1 + lp.bend);
    _c.set(s * 0.22, 0, 1).normalize();
    leg.Kt.copy(_b).addScaledVector(_c, bend);
  }
}

// orientation that maps local −Y onto dir: parallel-transported, then eased towards a reference twist
function orient(q, dir, ref, relax) {
  _c.copy(DOWN).applyQuaternion(q);
  _q3.setFromUnitVectors(_c, dir);
  q.premultiply(_q3);
  if (_c.crossVectors(dir, ref).length() > 0.35) {
    _d.copy(ref).addScaledVector(dir, -ref.dot(dir)).normalize();
    _c.crossVectors(_d, dir);
    _m.makeBasis(_c, _b.copy(dir).negate(), _d);
    _q3.setFromRotationMatrix(_m);
    q.slerp(_q3, relax);
  }
}
function limbMatrix(out, from, to, q, rest) {
  const len = _b.subVectors(to, from).length() || 1e-6;
  const s = len / rest, sxz = 1 / Math.sqrt(s);
  out.makeRotationFromQuaternion(q);
  const e = out.elements;
  e[0] *= sxz; e[1] *= sxz; e[2] *= sxz;
  e[4] *= s; e[5] *= s; e[6] *= s;
  e[8] *= sxz; e[9] *= sxz; e[10] *= sxz;
  e[12] = from.x; e[13] = from.y; e[14] = from.z;
}

function updateRig() {
  const R = PH.root;
  root.position.copy(R.p);
  torsoMatrix(P.torso.matrix);

  // head: bobbles on a soft joint at the neck
  _a.set(0, D.neckY, 0).applyMatrix4(P.torso.matrix).add(PH.headOff);
  _eu.set(PH.headX.x, PH.headY.x, PH.headZ.x, 'YXZ');
  _q2.setFromRotationMatrix(P.torso.matrix).multiply(_q.setFromEuler(_eu));
  P.head.matrix.makeRotationFromQuaternion(_q2);
  {
    const e = P.head.matrix.elements;
    e[12] = _a.x + e[4] * HEAD.b; e[13] = _a.y + e[5] * HEAD.b; e[14] = _a.z + e[6] * HEAD.b;
  }
  P.hips.matrix.identity();

  for (let i = 0; i < 2; i++) {
    const arm = PH.arms[i], S = i ? 'R' : 'L';
    _S.set(arm.side * D.shX, D.shY - pose.shoulderDrop, 0).applyMatrix4(P.torso.matrix);
    _a.subVectors(arm.E, _S).normalize();
    orient(arm.qU, _a, FWD, 0.2);
    limbMatrix(P['upperArm' + S].matrix, _S, arm.E, arm.qU, D.arm1);
    _a.subVectors(arm.H, arm.E).normalize();
    orient(arm.qF, _a, FWD, 0.2);
    limbMatrix(P['foreArm' + S].matrix, arm.E, arm.H, arm.qF, D.arm2);
    const hm = P['hand' + S].matrix, hs = pose.hand[i];
    hm.makeRotationFromQuaternion(arm.qF);
    const e = hm.elements;
    e[0] *= hs; e[1] *= hs; e[2] *= hs; e[4] *= hs; e[5] *= hs; e[6] *= hs; e[8] *= hs; e[9] *= hs; e[10] *= hs;
    e[12] = arm.H.x + _a.x * 0.02; e[13] = arm.H.y + _a.y * 0.02; e[14] = arm.H.z + _a.z * 0.02;
  }
  for (let i = 0; i < 2; i++) {
    const leg = PH.legs[i], S = i ? 'R' : 'L';
    _S.set(leg.side * D.hipX, D.hipY, 0);
    _a.subVectors(leg.K, _S).normalize();
    orient(leg.qT, _a, FWD, 0.2);
    limbMatrix(P['thigh' + S].matrix, _S, leg.K, leg.qT, D.leg1);
    _a.subVectors(leg.F, leg.K).normalize();
    orient(leg.qS, _a, FWD, 0.2);
    limbMatrix(P['shin' + S].matrix, leg.K, leg.F, leg.qS, D.leg2);
    // the foot stays flat while planted and droops along the shin in the air
    const lift = smooth(0.05, 0.4, leg.F.y + R.p.y - D.ankleY - pose.leg[i].lift);
    _q.setFromUnitVectors(DOWN, _a).multiply(_q2.setFromAxisAngle(XAXIS, 0.5));
    leg.qFoot.identity().slerp(_q, lift);
    P['foot' + S].matrix.makeRotationFromQuaternion(leg.qFoot);
    const e = P['foot' + S].matrix.elements;
    e[12] = leg.F.x; e[13] = leg.F.y; e[14] = leg.F.z;
  }
  root.updateMatrixWorld(true);
}

// ── deformers ──
function warpOnly(v, out) { deformXYZ(v.x, v.y, v.z, false); return out.set(_dx, _dy, _dz); }
function anchorCS(anchor, out) { return warpOnly(_a.copy(anchor.p0).applyMatrix4(anchor.part.matrix), out); }
function allocDef(anchor, r, freq, zeta) {
  let d = PH.defs.find((x) => x.dead);
  if (!d) {
    if (PH.defs.length < MAX_DEF) { d = { c: V3(), o: V3(), v: V3(), dead: false }; PH.defs.push(d); }
    else { d = PH.defs.filter((x) => !x.held).sort((a, b) => a.age - b.age)[0]; if (!d) return null; }
  }
  d.anchor = anchor; d.r = r; d.w = freq * TAU; d.z = zeta; d.held = false; d.dead = false; d.age = 0;
  d.o.set(0, 0, 0); d.v.set(0, 0, 0);
  return d;
}
function updateDeformers(dt) {
  for (const d of PH.defs) {
    if (d.dead) continue;
    d.age += dt;
    if (d.anchor) anchorCS(d.anchor, d.c);
    if (d.held) continue;
    const n = Math.max(1, Math.ceil(dt * d.w / 0.3)), h = dt / n;
    for (let i = 0; i < n; i++) {
      d.v.x += (-d.w * d.w * d.o.x - 2 * d.z * d.w * d.v.x) * h;
      d.v.y += (-d.w * d.w * d.o.y - 2 * d.z * d.w * d.v.y) * h;
      d.v.z += (-d.w * d.w * d.o.z - 2 * d.z * d.w * d.v.z) * h;
      d.o.addScaledVector(d.v, h);
    }
    if (d.o.lengthSq() < 4e-6 && d.v.lengthSq() < 2e-3) { d.dead = true; d.anchor = null; }
  }
  defs.length = 0;
  for (const d of PH.defs) if (!d.dead) defs.push(d);
}

function settleLimbs() {
  torsoMatrix(P.torso.matrix);
  for (let i = 0; i < 2; i++) {
    const arm = PH.arms[i], a = pose.arm[i];
    _S.set(arm.side * D.shX, D.shY - pose.shoulderDrop, 0).applyMatrix4(P.torso.matrix);
    arm.E.copy(_S).addScaledVector(_t.set(a.u[0], a.u[1], a.u[2]).transformDirection(P.torso.matrix), D.arm1);
    arm.H.copy(arm.E).addScaledVector(_t.set(a.f[0], a.f[1], a.f[2]).transformDirection(P.torso.matrix), D.arm2);
    arm.Ep.copy(arm.E); arm.Hp.copy(arm.H); arm.stretch = arm.stretchT = 1; arm.drive = 0;
    const leg = PH.legs[i];
    _S.set(leg.side * D.hipX, D.hipY, 0);
    leg.F.set(leg.side * pose.leg[i].x, D.ankleY, pose.leg[i].z);
    leg.K.addVectors(_S, leg.F).multiplyScalar(0.5); leg.K.z += 0.06;
    leg.Kp.copy(leg.K); leg.Fp.copy(leg.F); leg.Kt.copy(leg.K); leg.stretch = leg.stretchT = 1; leg.drive = 0;
  }
}
function resetPhysics(drop) {
  const R = PH.root;
  R.p.set(0, drop || 0, 0); R.v.set(0, 0, 0); R.a.set(0, 0, 0); R.grounded = !drop; R.air = drop ? 1 : 0;
  PH.sy.snap(1); PH.leanX.snap(0); PH.leanZ.snap(0); PH.twist.snap(0);
  PH.spineX.snap(0); PH.spineY.snap(0); PH.spineZ.snap(0);
  PH.headX.snap(0); PH.headY.snap(0); PH.headZ.snap(0);
  PH.headOff.set(0, 0, 0); PH.headOffV.set(0, 0, 0);
  PH.excite = 0; PH.jump = 0; PH.shake = 0;
  for (const d of PH.defs) { d.dead = true; d.held = false; d.anchor = null; }
  grabs.length = 0;
  warp.sy = 1; warp.sxz = 1; warp.twist = 0; warp.leanX = 0; warp.leanZ = 0;
  defs.length = 0;
  reacts.stretch = reacts.squash = reacts.jolt = reacts.touch = 0;
  settleLimbs();
  updateRig();
}
