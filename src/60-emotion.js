// ───────────────────────────── emotion & face ─────────────────────────────
const state = { mode: 'box', tool: 'grab', emotion: null, time: 0, hello: 0 };
const EMOTIONS = ['happy', 'sad', 'angry', 'surprised', 'sleepy'];
const ARM_REST = { u: [0.38, -0.92, 0.04], f: [0.16, -0.96, 0.22] };
const look = { x: 0, y: 0, tx: 0, ty: 0, idle: 9, wander: 0 };

function setArm(i, u, f, w = 1) {
  const s = i ? 1 : -1, a = pose.arm[i];
  for (let k = 0; k < 3; k++) { a.u[k] = lerp(ARM_REST.u[k], u[k], w); a.f[k] = lerp(ARM_REST.f[k], f[k], w); }
  a.u[0] *= s; a.f[0] *= s;
}
const sleepyNod = (t) => { const c = t % 5.6; return smooth(0.6, 3.4, c) * (1 - smooth(3.7, 3.95, c)); };
const sleepyJerk = (t) => { const c = t % 5.6; return smooth(3.7, 3.9, c) * (1 - smooth(4.1, 5.0, c)); };
const sleepyYawn = (t) => { const c = t % 9.5; return smooth(5.2, 6.0, c) * (1 - smooth(7.4, 8.2, c)); };

function computePose(t) {
  const e = state.emotion, p = pose;
  const breath = Math.sin(t * 1.9);
  p.sy = 1 + 0.011 * breath;
  p.leanX = 0.012 * Math.sin(t * 0.7); p.leanZ = 0.008 * Math.sin(t * 0.53 + 1);
  p.spineX = 0.012 * breath; p.spineY = 0; p.spineZ = 0.012 * Math.sin(t * 0.7); p.twist = 0;
  p.headX = -0.014 * breath - look.y * 0.15; p.headY = look.x * 0.26; p.headZ = 0.022 * Math.sin(t * 0.5 + 1.3);
  p.headDy = 0; p.shoulderDrop = 0; p.armStiff = 1;
  for (const l of p.leg) { l.x = 0.245; l.z = 0; l.lift = 0; l.bend = 0; }
  p.hand[0] = p.hand[1] = 1;
  setArm(0, ARM_REST.u, ARM_REST.f); setArm(1, ARM_REST.u, ARM_REST.f);

  if (e === 'happy') {
    // bouncy, head tilted, one arm waving hello
    const cyc = (t + 0.25) % 4.4;
    const wave = smooth(0, 0.3, cyc) * (1 - smooth(2.5, 3.0, cyc));
    const hop = Math.abs(Math.sin(t * 5.4));
    p.sy += 0.03 * hop;
    p.leanX += 0.05 * Math.sin(t * 2.7);
    p.spineZ += 0.045 * Math.sin(t * 2.7);
    p.headZ += 0.03 + 0.13 * wave;
    p.headX += -0.07;
    p.leg[0].lift = 0.055 * Math.max(0, Math.sin(t * 5.4));
    p.leg[1].lift = 0.055 * Math.max(0, -Math.sin(t * 5.4));
    setArm(1, [0.74, 0.60, 0.12], [0.08 + 0.56 * Math.sin(t * 11), 0.96, 0.10], wave);
    setArm(0, [0.42, -0.89, 0.10], [0.26, -0.93, 0.26], 0.85);
    p.arm[0].u[1] += 0.05 * hop;
  } else if (e === 'sad') {
    // slumped, head down, arms and shoulders drooping
    const sigh = Math.sin(t * 1.05);
    p.sy = 0.962 + 0.014 * sigh;
    p.spineX = 0.25 + 0.02 * sigh; p.spineZ = -0.03;
    p.headX = 0.3 + 0.02 * sigh; p.headZ = -0.11 + 0.02 * Math.sin(t * 0.6);
    p.headDy = -0.035; p.shoulderDrop = 0.055;
    p.leanX = 0.03 * Math.sin(t * 0.8); p.leanZ = 0.03;
    for (const l of p.leg) { l.x = 0.215; l.bend = 0.25; }
    setArm(0, [0.12, -0.98, 0.17], [0.0, -0.96, 0.27]); setArm(1, [0.12, -0.98, 0.17], [0.0, -0.96, 0.27]);
    p.armStiff = 0.7;
  } else if (e === 'angry') {
    // fists up in front, wide stance, stomping, trembling
    const tr = Math.sin(t * 41), tr2 = Math.sin(t * 33 + 1);
    const st = (t * 1.25) % 2;
    const lift = (ph) => (ph > 0 && ph < 0.42 ? 0.11 * Math.sin(ph / 0.42 * Math.PI) : 0);
    p.sy = 0.97; p.spineX = 0.15; p.headX = 0.13; p.headZ = 0.02 * tr2;
    p.leanX = 0.012 * tr; p.leanZ = 0.05;
    p.leg[0].x = 0.35; p.leg[1].x = 0.35; p.leg[0].z = 0.03; p.leg[1].z = 0.03;
    p.leg[0].lift = lift(st); p.leg[1].lift = lift(st - 1);
    const pump = Math.sin(t * 12);
    setArm(1, [0.40, -0.60, 0.69], [-0.10, 0.30 + 0.10 * pump, 0.95]);
    setArm(0, [0.40, -0.60, 0.69], [-0.10, 0.30 - 0.10 * pump, 0.95]);
    p.armStiff = 1.3;
    p.hand[0] = p.hand[1] = 0.9;
  } else if (e === 'surprised') {
    // stretched tall, arms thrown up, leaning back
    const tr = Math.sin(t * 47);
    p.sy = 1.07; p.spineX = -0.15; p.headX = -0.13; p.headDy = 0.03;
    p.leanX = 0.006 * tr; p.leanZ = -0.02;
    p.leg[0].x = 0.18; p.leg[1].x = 0.18; p.leg[0].lift = 0.02; p.leg[1].lift = 0.02;
    setArm(0, [0.56, 0.82, -0.06], [0.34, 0.94, 0.02]); setArm(1, [0.56, 0.82, -0.06], [0.34, 0.94, 0.02]);
    p.armStiff = 1.4;
    p.hand[0] = p.hand[1] = 1.12;
  } else if (e === 'sleepy') {
    // limp arms, slow sway, head nodding off and jerking awake
    const nod = sleepyNod(t), jerk = sleepyJerk(t), yawn = sleepyYawn(t), br = Math.sin(t * 0.95);
    p.sy = 0.972 + 0.02 * br;
    p.spineX = 0.12 + 0.05 * nod - 0.05 * jerk + 0.02 * br;
    p.headX = 0.08 + 0.34 * nod - 0.2 * jerk - 0.18 * yawn;
    p.headZ = 0.07 * Math.sin(t * 0.55) + 0.06 * nod;
    p.leanX = 0.055 * Math.sin(t * 0.55); p.leanZ = 0.03 * Math.sin(t * 0.4 + 2);
    for (const l of p.leg) { l.x = 0.23; l.bend = 0.3; }
    setArm(0, [0.10, -0.99, 0.05], [0.03, -1.0, 0.10]); setArm(1, [0.10, -0.99, 0.05], [0.03, -1.0, 0.10]);
    p.armStiff = 0.55;
  }

  // mid-jump: arms fly up
  if (PH.jump > 0.01) {
    const j = PH.jump;
    setArm(0, [0.52, 0.84, 0.05], [0.3, 0.95, 0.05], j); setArm(1, [0.52, 0.84, 0.05], [0.3, 0.95, 0.05], j);
    p.sy += 0.1 * j;
  }
  p.armStiff *= lerp(1, 0.55, PH.root.air);
}

// ── face ──
const FACES = {
  calm:      { open: 1, slope: 0, sx: 1, sy: 1, bend: 0, lower: 0, browShow: 0, browDy: 0, browRot: 0, browCurve: 0, mOpen: 0, smile: 0.5, width: 0.55, round: 0, flat: 0.35, teethU: 0, teethL: 0, tongue: 0, blush: 0.4 },
  happy:     { open: 1, slope: 0, sx: 1.05, sy: 1.02, bend: 0, lower: 0.2, browShow: 0, browDy: 0.02, browRot: 0, browCurve: 0, mOpen: 0.62, smile: 1, width: 0.8, round: 0, flat: 0.95, teethU: 0, teethL: 0, tongue: 1, blush: 0.95 },
  sad:       { open: 0.7, slope: -0.8, sx: 0.96, sy: 1, bend: 0, lower: 0, browShow: 1, browDy: 0.015, browRot: -0.5, browCurve: -0.15, mOpen: 0.05, smile: -0.95, width: 0.5, round: 0, flat: 0, teethU: 0, teethL: 0, tongue: 0, blush: 0.15 },
  angry:     { open: 0.6, slope: 1.0, sx: 1, sy: 0.9, bend: 0, lower: 0, browShow: 1, browDy: -0.045, browRot: 0.6, browCurve: 0.1, mOpen: 0.36, smile: -0.5, width: 0.72, round: 0, flat: 0.95, teethU: 1, teethL: 1, tongue: 0, blush: 0.75 },
  surprised: { open: 1, slope: 0, sx: 1.22, sy: 1.3, bend: 0, lower: 0, browShow: 1, browDy: 0.1, browRot: 0.05, browCurve: 0.5, mOpen: 0.95, smile: 0, width: 0.34, round: 1, flat: 0, teethU: 0, teethL: 0, tongue: 0, blush: 0.3 },
  sleepy:    { open: 0.36, slope: -0.3, sx: 0.98, sy: 0.92, bend: 0, lower: 0, browShow: 0.6, browDy: -0.02, browRot: -0.22, browCurve: 0, mOpen: 0.14, smile: 0, width: 0.24, round: 1, flat: 0, teethU: 0, teethL: 0, tongue: 0, blush: 0.55 },
};
const face = Object.assign({ lid: 0, gx: 0, gy: 0, tilt: 0, eyeDy: 0, spread: 1, mouthDy: 0, browLen: 1 }, FACES.calm);
const faceT = {};
const blink = { next: 1.4, t: -1, force: 0, double: false };

function stepBlink(dt) {
  if (blink.force > 0) blink.force -= dt;
  blink.next -= dt;
  if (state.emotion === 'surprised') blink.next = Math.max(blink.next, 0.6);
  if (blink.t < 0 && (blink.next <= 0 || blink.force > 0)) { blink.t = 0; blink.double = Math.random() < 0.2; }
  let v = 0;
  if (blink.t >= 0) {
    blink.t += dt;
    v = blink.t < 0.06 ? blink.t / 0.06 : blink.t < 0.1 ? 1 : Math.max(0, 1 - (blink.t - 0.1) / 0.08);
    if (blink.t > 0.18) {
      if (blink.double) { blink.t = -1; blink.double = false; blink.next = 0.1; }
      else { blink.t = -1; blink.next = rand(2.2, 5.4); }
    }
  }
  return v;
}

function computeFace(t, dt) {
  const e = state.emotion, T = faceT;
  Object.assign(T, FACES[e || 'calm']);
  if (e === 'sleepy') {
    const nod = sleepyNod(t), jerk = sleepyJerk(t), yawn = sleepyYawn(t);
    T.open = clamp(0.4 + 0.55 * nod - 0.35 * jerk, 0.08, 1);
    T.mOpen = Math.max(T.mOpen, 0.9 * yawn);
    T.width = lerp(T.width, 0.42, yawn);
    T.sy = 0.92 - 0.12 * yawn;
  } else if (e === 'happy') {
    T.mOpen = 0.5 + 0.18 * (0.5 + 0.5 * Math.sin(t * 5.4));
  }
  // physical reactions layer on top of the mood
  const st = reacts.stretch, sq = reacts.squash, jl = reacts.jolt, touch = reacts.touch;
  const surprise = Math.max(st, jl);
  if (surprise > 0.02) {
    T.mOpen = Math.max(T.mOpen, 0.9 * surprise);
    T.smile *= 1 - surprise; T.round = Math.max(T.round, surprise);
    T.width = lerp(T.width, 0.4, surprise);
    T.teethU *= 1 - surprise; T.teethL *= 1 - surprise; T.tongue *= 1 - surprise; T.flat *= 1 - surprise;
    T.sx *= 1 + 0.16 * jl; T.sy *= 1 + 0.2 * jl;
    T.browDy += 0.07 * surprise; T.browShow = Math.max(T.browShow, surprise);
  }
  if (sq > 0.02) {
    T.open *= 1 - smooth(0.1, 0.34, sq);   // squished shut rather than half-lidded
    T.width *= 1 + 0.5 * sq; T.smile *= 1 - 0.7 * sq; T.mOpen = Math.max(T.mOpen, 0.28 * sq);
    T.browDy -= 0.03 * sq;
  }
  if (touch > 0.02) {
    T.mOpen = Math.max(T.mOpen, 0.55 * touch); T.round = Math.max(T.round, touch); T.smile *= 1 - 0.5 * touch;
  }
  if (reacts.air > 0.3 && e !== 'sad' && e !== 'sleepy' && e !== 'angry') {
    const a = (reacts.air - 0.3) / 0.7;
    T.mOpen = Math.max(T.mOpen, 0.5 * a); T.smile = Math.max(T.smile, 0.6 * a);
    T.sx *= 1 + 0.08 * a; T.sy *= 1 + 0.1 * a;
  }
  for (const k in T) face[k] = damp(face[k], T[k], k === 'mOpen' || k === 'sx' || k === 'sy' ? 18 : 12, dt);
  face.lid = 1 - face.open * (1 - stepBlink(dt));
  face.gx = look.x * 0.05;
  face.gy = look.y * 0.034;
}

const _fs = { z: 0, nx: 0, ny: 0, nz: 1 };
function updateFaceMeshes() {
  const bt = sat(PH.bubble.x), cy = HEAD.panel.cy, f = face, gx = f.gx, gy = f.gy;

  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    const cx = s * 0.255 * f.spread + gx, cyy = cy + 0.07 + gy + f.eyeDy;
    const rx = 0.072 * f.sx, ry = 0.108 * f.sy, rz = 0.036;
    const lidY0 = ry * (0.62 - 1.25 * f.lid);
    const lowOpen = -ry * (1 - 1.7 * f.lower);
    const closed = smooth(0.55, 1, f.lid);
    const pos = FACE.eyes[i].geometry.attributes.position.array, nor = FACE.eyes[i].geometry.attributes.normal.array, dirs = FACE.dirs;
    const ct = Math.cos(f.tilt * s), st = Math.sin(f.tilt * s);
    for (let v = 0; v < dirs.length; v += 3) {
      const dx = dirs[v], dy = dirs[v + 1], dz = dirs[v + 2];
      const x = dx * rx;
      let y = dy * ry;
      const lidY = lidY0 + f.slope * s * x;
      if (y > lidY) y = lidY;
      const lowY = lerp(lowOpen, lidY - 0.02, closed);
      if (y < lowY) y = lowY;
      const xr = x / rx;
      y += f.bend * ry * (0.5 - xr * xr);
      const X = cx + x * ct - y * st, Y = cyy + x * st + y * ct;
      faceSurface(X, Y, bt, _fs);
      pos[v] = X; pos[v + 1] = Y; pos[v + 2] = _fs.z + dz * rz + 0.003;
      const nx = dx / rx, ny = dy / ry, nz = dz / rz, l = Math.hypot(nx, ny, nz) || 1;
      nor[v] = nx / l; nor[v + 1] = ny / l; nor[v + 2] = nz / l;
    }
    FACE.eyes[i].geometry.attributes.position.needsUpdate = true;
    FACE.eyes[i].geometry.attributes.normal.needsUpdate = true;

    // catchlight
    const gl = FACE.glints[i];
    const gxv = cx - 0.3 * rx, gyv = cyy + Math.min(0.42 * ry, lidY0 - 0.04);
    faceSurface(gxv, gyv, bt, _fs);
    const gs = 0.024 * (1 - smooth(0.4, 0.7, f.lid));
    gl.matrix.makeScale(gs, gs, gs * 0.6).setPosition(gxv, gyv, _fs.z + rz * 0.84 + 0.006);

    // brow: u = +1 is the inner end
    const bp = FACE.brows[i].geometry.attributes.position.array, M = bp.length / 6;
    const bx = s * 0.255 + gx * 0.6, by = cy + 0.225 + f.browDy + gy * 0.6;
    const len = 0.085 * (0.3 + 0.7 * f.browShow) * f.browLen, th = 0.024 * f.browShow;
    const cr = Math.cos(f.browRot), sr = Math.sin(f.browRot);
    for (let j = 0; j < M; j++) {
      const u = -1 + 2 * j / (M - 1);
      const cap = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u), 6)));
      const X = bx - s * u * len * cr;
      const Y = by - u * len * sr + f.browCurve * len * (0.5 - u * u);
      for (let k = 0; k < 2; k++) {
        const YY = Y + (k ? 0.5 : -0.5) * th * cap;
        faceSurface(X, YY, bt, _fs);
        const o = (j * 2 + k) * 3;
        bp[o] = X; bp[o + 1] = YY; bp[o + 2] = _fs.z + 0.01;
      }
    }
    FACE.brows[i].geometry.attributes.position.needsUpdate = true;
  }

  // mouth: a dark shape with optional teeth and tongue, all built from the same lip curves
  {
    const mp = FACE.mouth.geometry.attributes.position.array, M = mp.length / 24;
    const w = lerp(0.2 * f.width, 0.075, f.round);
    const mx = gx * 0.6, my = cy - 0.185 + f.mouthDy + gy * 0.5;
    const th = 0.02, e = Math.min(0.9, th / w);
    const hu = lerp(0.045 * (1 - 0.78 * f.flat), 0.078, f.round), hl = lerp(0.115, 0.078, f.round);
    const nT = 2 + 3 * f.flat * (1 - f.round), nB = 2.2;
    for (let j = 0; j < M; j++) {
      const u = -1 + 2 * j / (M - 1), au = Math.abs(u), x = u * w;
      const c = f.smile * 0.06 * (u * u - 0.3);
      const poT = Math.pow(Math.max(0, 1 - Math.pow(au, nT)), 1 / nT), poB = Math.pow(Math.max(0, 1 - Math.pow(au, nB)), 1 / nB);
      const pl = au < 1 - e ? 1 : Math.sqrt(Math.max(0, 1 - Math.pow((au - (1 - e)) / e, 2)));
      const top = c + hu * f.mOpen * poT + th * 0.5 * pl, bot = c - hl * f.mOpen * poB - th * 0.5 * pl;
      const h = Math.max(0, top - bot), mid = (top + bot) / 2;
      const tU = f.teethU, tL = f.teethL, tg = f.tongue;
      const bands = [
        [bot, top, 0.006],
        [tU > 0.01 ? lerp(top, mid + 0.004, tU) - 0.012 * tU : top, top - 0.012 * tU, 0.009],
        [bot + 0.012 * tL, tL > 0.01 ? lerp(bot, mid - 0.004, tL) + 0.012 * tL : bot, 0.009],
        [bot + 0.008 * tg, bot + (0.008 + 0.45 * h * poB) * tg, 0.008],
      ];
      for (let si = 0; si < 4; si++) for (let k = 0; k < 2; k++) {
        const Y = my + bands[si][k];
        faceSurface(mx + x, Y, bt, _fs);
        const o = ((si * M + j) * 2 + k) * 3;
        mp[o] = mx + x; mp[o + 1] = Y; mp[o + 2] = _fs.z + bands[si][2];
      }
    }
    FACE.mouth.geometry.attributes.position.needsUpdate = true;
  }

  // blush
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, bp = FACE.blush[i].geometry.attributes.position.array, G = 8;
    const cx = s * 0.43 + gx * 0.5, cyy = cy - 0.125 + gy * 0.5;
    for (let j = 0; j <= G; j++) for (let k = 0; k <= G; k++) {
      const X = cx + (k / G - 0.5) * 0.24, Y = cyy + (j / G - 0.5) * 0.15;
      faceSurface(X, Y, bt, _fs);
      const o = (j * (G + 1) + k) * 3;
      bp[o] = X; bp[o + 1] = Y; bp[o + 2] = _fs.z + 0.008;
    }
    FACE.blush[i].geometry.attributes.position.needsUpdate = true;
  }
  DECAL.blush.opacity = 0.62 * f.blush;
}

function setEmotion(name) {
  const next = name && name !== state.emotion ? name : null;
  if (next === state.emotion) return;
  state.emotion = next;
  blink.force = 0.2;
  const onGround = PH.root.p.y < 0.03;
  if (next === 'surprised') {
    if (onGround) PH.root.v.y = 3.6;
    PH.sy.kick(1.6); PH.headOffV.y += 1.2; reacts.jolt = 1;
  } else if (next === 'happy') {
    if (onGround) PH.root.v.y = 2.4;
    PH.sy.kick(0.9);
  } else if (next === 'angry') {
    if (onGround) PH.root.v.y = 1.6;
    PH.leanX.kick(2.2); reacts.jolt = Math.max(reacts.jolt, 0.5);
  } else if (next === 'sad') {
    PH.sy.kick(-0.8); PH.headOffV.y -= 0.8;
  } else if (next === 'sleepy') {
    PH.sy.kick(-0.5);
  }
  updateUI();
}
