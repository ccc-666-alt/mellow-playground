// ───────────────────────────── geometry ─────────────────────────────
// Every part exists twice with identical topology: a "box" shape (soft-toy rounded box) and a
// "bubble" shape (superellipsoid jelly). Box/Bubble mode lerps positions and normals on the CPU.
const MORPHS = [];
let bakedT = -1;
function registerMorph(geo, boxPos, boxNor, bubPos, bubNor, boxCol, bubCol) {
  MORPHS.push({ geo, boxPos, boxNor, bubPos, bubNor, boxCol, bubCol });
}
function bakeMorph(t) {
  if (Math.abs(t - bakedT) < 2e-4) return;
  bakedT = t;
  for (const m of MORPHS) {
    const p = m.geo.attributes.position.array, n = m.geo.attributes.normal.array;
    if (t <= 0) { p.set(m.boxPos); n.set(m.boxNor); }
    else if (t >= 1) { p.set(m.bubPos); n.set(m.bubNor); }
    else {
      const bp = m.boxPos, up = m.bubPos, bn = m.boxNor, un = m.bubNor;
      for (let i = 0; i < p.length; i += 3) {
        p[i] = bp[i] + (up[i] - bp[i]) * t;
        p[i + 1] = bp[i + 1] + (up[i + 1] - bp[i + 1]) * t;
        p[i + 2] = bp[i + 2] + (up[i + 2] - bp[i + 2]) * t;
        const nx = bn[i] + (un[i] - bn[i]) * t, ny = bn[i + 1] + (un[i + 1] - bn[i + 1]) * t, nz = bn[i + 2] + (un[i + 2] - bn[i + 2]) * t;
        const l = Math.hypot(nx, ny, nz) || 1;
        n[i] = nx / l; n[i + 1] = ny / l; n[i + 2] = nz / l;
      }
    }
    m.geo.attributes.position.needsUpdate = true;
    m.geo.attributes.normal.needsUpdate = true;
    if (m.boxCol) {
      const c = m.geo.attributes.color.array, bc = m.boxCol, uc = m.bubCol;
      if (t <= 0) c.set(bc); else if (t >= 1) c.set(uc);
      else for (let i = 0; i < c.length; i++) c[i] = bc[i] + (uc[i] - bc[i]) * t;
      m.geo.attributes.color.needsUpdate = true;
    }
  }
}
function paint(geo, hex) {
  const c = C(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

// ── rounded box ↔ superellipsoid ──
const CUBE_FACES = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];
function axisLines(e, r, flat, fil) {
  const f = clamp(1 - (r || 0) / e, 0, 1), out = [];
  if (f > 1 - 1e-3) { for (let i = 0; i <= flat; i++) out.push(-1 + 2 * i / flat); return out; }
  for (let i = 0; i < fil; i++) out.push(-1 + (1 - f) * i / fil);
  if (f > 1e-3) for (let i = 0; i <= flat; i++) out.push(-f + 2 * f * i / flat); else out.push(0);
  for (let i = 1; i <= fil; i++) out.push(f + (1 - f) * i / fil);
  return out;
}
function blobSurface(shape, q, out) {
  if (shape.p !== undefined) {
    const p = shape.p, x = q[0], y = q[1], z = q[2], x2 = x * x, y2 = y * y, z2 = z * z;
    let dx = x * Math.sqrt(Math.max(0, 1 - y2 / 2 - z2 / 2 + y2 * z2 / 3));
    let dy = y * Math.sqrt(Math.max(0, 1 - z2 / 2 - x2 / 2 + z2 * x2 / 3));
    let dz = z * Math.sqrt(Math.max(0, 1 - x2 / 2 - y2 / 2 + x2 * y2 / 3));
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    const r = Math.pow(Math.pow(Math.abs(dx / shape.a), p) + Math.pow(Math.abs(dy / shape.b), p) + Math.pow(Math.abs(dz / shape.c), p), -1 / p);
    out[0] = dx * r; out[1] = dy * r; out[2] = dz * r;
  } else {
    const a = shape.a, b = shape.b, c = shape.c, r = shape.r;
    const px = q[0] * a, py = q[1] * b, pz = q[2] * c;
    const qx = px - clamp(px, -(a - r), a - r), qy = py - clamp(py, -(b - r), b - r), qz = pz - clamp(pz, -(c - r), c - r);
    const l = Math.hypot(qx, qy, qz);
    if (l > 1e-9) { out[0] = px - qx + qx / l * r; out[1] = py - qy + qy / l * r; out[2] = pz - qz + qz / l * r; }
    else { out[0] = px; out[1] = py; out[2] = pz; }
  }
}
function makeBlob(box, bub, o = {}) {
  const flat = o.flat ?? 5, fil = o.fil ?? 4, post = o.post || null;
  const L = [axisLines(box.a, box.r, flat, fil), axisLines(box.b, box.r, flat, fil), axisLines(box.c, box.r, flat, fil)];
  const count = 2 * (L[0].length * L[1].length + L[1].length * L[2].length + L[2].length * L[0].length);
  const shapes = [box, bub];
  const out = shapes.map(() => ({ pos: new Float32Array(count * 3), nor: new Float32Array(count * 3) }));
  const index = [];
  const q = [0, 0, 0], p0 = [0, 0, 0], pa = [0, 0, 0], pb = [0, 0, 0], pc = [0, 0, 0], pd = [0, 0, 0];
  let vi = 0;
  for (const f of CUBE_FACES) {
    const nA = f.n[0] !== 0 ? 0 : f.n[1] !== 0 ? 1 : 2;
    const uA = f.u[0] !== 0 ? 0 : f.u[1] !== 0 ? 1 : 2;
    const vA = f.v[0] !== 0 ? 0 : f.v[1] !== 0 ? 1 : 2;
    const su = Math.sign(f.u[uA]), sv = Math.sign(f.v[vA]);
    // q[uA] = su * UL[i] already runs along f.u, so the line order must not be reversed
    const UL = L[uA], VL = L[vA];
    const base = vi;
    for (let j = 0; j < VL.length; j++) {
      for (let i = 0; i < UL.length; i++) {
        for (let s = 0; s < 2; s++) {
          const shape = shapes[s], dst = out[s];
          const at = (du, dv, o2) => {
            q[nA] = f.n[nA]; q[uA] = su * (UL[i] + du); q[vA] = sv * (VL[j] + dv);
            blobSurface(shape, q, o2);
            if (post) post(o2, q);
          };
          const e = 0.004;
          at(0, 0, p0); at(e, 0, pa); at(-e, 0, pb); at(0, e, pc); at(0, -e, pd);
          const ux = pa[0] - pb[0], uy = pa[1] - pb[1], uz = pa[2] - pb[2];
          const vx = pc[0] - pd[0], vy = pc[1] - pd[1], vz = pc[2] - pd[2];
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          let l = Math.hypot(nx, ny, nz);
          if (l < 1e-12) { nx = p0[0]; ny = p0[1]; nz = p0[2]; l = Math.hypot(nx, ny, nz) || 1; }
          nx /= l; ny /= l; nz /= l;
          if (nx * p0[0] + ny * p0[1] + nz * p0[2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
          const k = vi * 3;
          dst.pos[k] = p0[0]; dst.pos[k + 1] = p0[1]; dst.pos[k + 2] = p0[2];
          dst.nor[k] = nx; dst.nor[k + 1] = ny; dst.nor[k + 2] = nz;
        }
        vi++;
      }
    }
    const W = UL.length, Hh = VL.length;
    for (let j = 0; j < Hh - 1; j++) for (let i = 0; i < W - 1; i++) {
      const a = base + j * W + i, b = a + 1, c = a + W, d = c + 1;
      index.push(a, b, d, a, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(out[0].pos.slice(), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(out[0].nor.slice(), 3));
  geo.setIndex(index);
  geo.userData.index = index;
  registerMorph(geo, out[0].pos, out[0].nor, out[1].pos, out[1].nor);
  geo.boundingSphere = new THREE.Sphere(V3(), Math.hypot(box.a, box.b, box.c) * 1.12);
  return geo;
}

// ── the head: rounded box with a recessed, pixel-stepped face panel ──
// Rings of N samples run from the back pole to the front. The hole contour is a staircase
// polygon; in bubble mode the same samples trace a smooth superellipse.
const HEAD = {
  a: 0.76, b: 0.68, c: 0.57, r: 0.35, rz: 0.29,
  panel: { cx: 0, cy: -0.04, hw: 0.55, hh: 0.375, step: 0.105, steps: 2, recess: 0.08, lip: 0.04, rb: 0.022 },
};
const HEAD_BUB = {
  a: 0.75, b: 0.68, c: 0.62, p: 2.8,
  panel: { hw: 0.52, hh: 0.355, ph: 2.6, recess: 0.03, lip: 0.03, rb: 0.02 },
};
const HEAD_R = Math.hypot(HEAD.a, HEAD.b, HEAD.c) * 1.05;

function steppedRect(hw, hh, s, n) {
  const tr = [];
  for (let i = 0; i < n; i++) { tr.push([hw - i * s, hh - (n - i) * s]); tr.push([hw - (i + 1) * s, hh - (n - i) * s]); }
  const mx = (p) => [-p[0], p[1]], my = (p) => [p[0], -p[1]], mxy = (p) => [-p[0], -p[1]];
  const pts = [[hw, -(hh - n * s)]];
  for (const p of tr) pts.push(p);
  for (const p of tr.slice().reverse().map(mx)) pts.push(p);
  for (const p of tr.map(mxy)) pts.push(p);
  for (const p of tr.slice().reverse().map(my)) pts.push(p);
  return pts;
}

function buildHead() {
  const H = HEAD, B = HEAD_BUB, P = H.panel, PB = B.panel;
  const poly = steppedRect(P.hw, P.hh, P.step, P.steps);

  // sample angles: every step corner, the box corners, the fillet arcs, then fill in.
  let ang = [];
  for (const [x, y] of poly) ang.push(wrapAngle(Math.atan2(y, x)));
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) ang.push(wrapAngle(Math.atan2(sy * (H.b - H.rz), sx * (H.a - H.rz))));
  {
    const a0 = Math.atan2(H.b - H.r, H.a), a1 = Math.atan2(H.b, H.a - H.r);
    for (let k = 0; k <= 6; k++) {
      const t = lerp(a0, a1, k / 6);
      ang.push(wrapAngle(t), wrapAngle(Math.PI - t), wrapAngle(Math.PI + t), wrapAngle(TAU - t));
    }
  }
  ang.sort((a, b) => a - b);
  const maxGap = TAU / 128, A = [];
  for (let i = 0; i < ang.length; i++) {
    const a = ang[i], b = i + 1 < ang.length ? ang[i + 1] : ang[0] + TAU;
    if (b - a < 1e-5) continue;
    const n = Math.max(1, Math.ceil((b - a) / maxGap - 1e-6));
    for (let k = 0; k < n; k++) A.push(a + (b - a) * k / n);
  }
  const N = A.length;

  // hole contour samples (panel-centred) for both shapes
  const holeB = [], holeU = [], nrmU = [], segB = [], miterB = [];
  for (let i = 0; i < N; i++) {
    const dx = Math.cos(A[i]), dy = Math.sin(A[i]);
    let best = Infinity, bx = 0, by = 0;
    for (let j = 0; j < poly.length; j++) {
      const p0 = poly[j], p1 = poly[(j + 1) % poly.length];
      const ex = p1[0] - p0[0], ey = p1[1] - p0[1];
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = (p0[0] * ey - p0[1] * ex) / den;
      const u = (p0[0] * dy - p0[1] * dx) / den;
      if (t <= 0 || u < -1e-9 || u > 1 + 1e-9) continue;
      const uc = clamp(u, 0, 1);
      if (t < best - 1e-9) { best = t; bx = p0[0] + ex * uc; by = p0[1] + ey * uc; }
    }
    holeB.push([bx, by]);
    const ph = PB.ph;
    const r = Math.pow(Math.pow(Math.abs(dx / PB.hw), ph) + Math.pow(Math.abs(dy / PB.hh), ph), -1 / ph);
    holeU.push([dx * r, dy * r]);
    const nx = sgnpow(dx / PB.hw, ph - 1) / PB.hw, ny = sgnpow(dy / PB.hh, ph - 1) / PB.hh;
    const l = Math.hypot(nx, ny);
    nrmU.push([nx / l, ny / l]);
  }
  for (let i = 0; i < N; i++) {
    const p0 = holeB[i], p1 = holeB[(i + 1) % N];
    const ex = p1[0] - p0[0], ey = p1[1] - p0[1], l = Math.hypot(ex, ey);
    segB.push(l > 1e-7 ? [ey / l, -ex / l] : (segB[i - 1] || [1, 0]));
  }
  for (let i = 0; i < N; i++) {
    const n0 = segB[(i + N - 1) % N], n1 = segB[i], k = 1 + n0[0] * n1[0] + n0[1] * n1[1];
    miterB.push([(n0[0] + n1[0]) / k, (n0[1] + n1[1]) / k]);
  }

  // shape helpers
  const zsurf = (x, y) => B.c * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x / B.a), B.p) - Math.pow(Math.abs(y / B.b), B.p)), 1 / B.p);
  const bubN = (x, y, z) => {
    const nx = sgnpow(x / B.a, B.p - 1) / B.a, ny = sgnpow(y / B.b, B.p - 1) / B.b, nz = sgnpow(z / B.c, B.p - 1) / B.c;
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  };
  const bubRho = (th) => Math.pow(Math.pow(Math.abs(Math.cos(th) / B.a), B.p) + Math.pow(Math.abs(Math.sin(th) / B.b), B.p), -1 / B.p);
  const outer = (th, s) => {
    const Aa = H.a - s, Bb = H.b - s, R = Math.max(0, H.r - s);
    const dx = Math.cos(th), dy = Math.sin(th), ax = Math.abs(dx), ay = Math.abs(dy);
    const tx = ax > 1e-9 ? Aa / ax : Infinity, ty = ay > 1e-9 ? Bb / ay : Infinity;
    const t = Math.min(tx, ty);
    let x = dx * t, y = dy * t;
    if (R > 1e-6 && Math.abs(x) > Aa - R && Math.abs(y) > Bb - R) {
      const cx = Math.sign(dx) * (Aa - R), cy = Math.sign(dy) * (Bb - R);
      const dc = dx * cx + dy * cy, tt = dc + Math.sqrt(Math.max(0, dc * dc - cx * cx - cy * cy + R * R));
      x = dx * tt; y = dy * tt;
      return { x, y, nx: (x - cx) / R, ny: (y - cy) / R };
    }
    return tx < ty ? { x, y, nx: Math.sign(dx), ny: 0 } : { x, y, nx: 0, ny: Math.sign(dy) };
  };
  const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

  const posB = [], norB = [], posU = [], norU = [], col = [], colU = [], idx = [], rings = [];
  const yel = C(COL.head), pch = C(COL.face);
  const yC = [yel.r, yel.g, yel.b], pC = [pch.r, pch.g, pch.b];
  const tint = (c, k) => [c.r * k, c.g * k, c.b * k];
  function push(pb, nb, pu, nu, c, k = 1) {
    posB.push(pb[0], pb[1], pb[2]); norB.push(nb[0], nb[1], nb[2]);
    posU.push(pu[0], pu[1], pu[2]); norU.push(nu[0], nu[1], nu[2]);
    col.push(c[0], c[1], c[2]);
    const soft = c[0] === pC[0] && c[1] === pC[1] ? 1 : k;   // the face itself keeps its colour; baked shading relaxes
    colU.push(lerp(c[0], c[0] / k, soft), lerp(c[1], c[1] / k, soft), lerp(c[2], c[2] / k, soft));
  }
  function shared(fn) { const start = posB.length / 3; for (let i = 0; i < N; i++) fn(i); rings.push({ start, dup: false }); }
  function dup(fn) { const start = posB.length / 3; for (let i = 0; i < N; i++) { fn(i, i, 0); fn(i, (i + 1) % N, 1); } rings.push({ start, dup: true }); }
  function connect(a, b) {
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const a0 = a.dup ? a.start + 2 * i : a.start + i, a1 = a.dup ? a.start + 2 * i + 1 : a.start + j;
      const b0 = b.dup ? b.start + 2 * i : b.start + i, b1 = b.dup ? b.start + 2 * i + 1 : b.start + j;
      idx.push(a0, a1, b0, a1, b1, b0);
    }
  }

  const NB = 8, NF = 8, MR = 6, NL = 4;
  const PSI_O = Math.asin(Math.pow(0.86, B.p / 2));

  // back pole + back fillet
  push([0, 0, -H.c], [0, 0, -1], [0, 0, -B.c], [0, 0, -1], yC);
  for (let j = 1; j <= NB; j++) {
    const psi = j / NB * Math.PI / 2, sn = Math.sin(psi), cs = Math.cos(psi);
    const psb = j / NB * (Math.PI / 2 - 0.07), k = Math.pow(Math.sin(psb), 2 / B.p), zb = -B.c * Math.pow(Math.cos(psb), 2 / B.p);
    shared((i) => {
      const o = outer(A[i], H.rz * (1 - sn));
      const r = bubRho(A[i]) * k, ux = r * Math.cos(A[i]), uy = r * Math.sin(A[i]);
      push([o.x, o.y, -H.c + H.rz * (1 - cs)], [o.nx * sn, o.ny * sn, -cs], [ux, uy, zb], bubN(ux, uy, zb), yC);
    });
  }
  // side wall
  for (let j = 0; j < 3; j++) {
    const z = lerp(-H.c + H.rz, H.c - H.rz, j / 2);
    const psb = Math.PI / 2 + (j - 1) * 0.07, k = Math.pow(Math.sin(psb), 2 / B.p), zb = -B.c * sgnpow(Math.cos(psb), 2 / B.p);
    shared((i) => {
      const o = outer(A[i], 0);
      const r = bubRho(A[i]) * k, ux = r * Math.cos(A[i]), uy = r * Math.sin(A[i]);
      push([o.x, o.y, z], [o.nx, o.ny, 0], [ux, uy, zb], bubN(ux, uy, zb), yC);
    });
  }
  // front fillet
  for (let j = 1; j <= NF; j++) {
    const psi = j / NF * Math.PI / 2, sn = Math.sin(psi), cs = Math.cos(psi);
    const psb = lerp(Math.PI / 2 + 0.07, PSI_O, j / NF), k = Math.pow(Math.sin(psb), 2 / B.p), zb = B.c * Math.pow(Math.cos(psb), 2 / B.p);
    shared((i) => {
      const o = outer(A[i], H.rz * (1 - cs));
      const r = bubRho(A[i]) * k, ux = r * Math.cos(A[i]), uy = r * Math.sin(A[i]);
      push([o.x, o.y, H.c - H.rz + H.rz * sn], [o.nx * sn, o.ny * sn, cs], [ux, uy, zb], bubN(ux, uy, zb), yC);
    });
  }
  // front face, from the outline in to the lip of the panel
  const lip0B = [], lip0U = [], lipN = [];
  for (let i = 0; i < N; i++) {
    const hb = holeB[i], mb = miterB[i], hu = holeU[i], nu = nrmU[i];
    lip0B.push([P.cx + hb[0] + mb[0] * P.lip, P.cy + hb[1] + mb[1] * P.lip]);
    const ux = P.cx + hu[0] + nu[0] * PB.lip, uy = P.cy + hu[1] + nu[1] * PB.lip;
    lip0U.push([ux, uy]);
    lipN.push(bubN(ux, uy, zsurf(ux, uy)));
  }
  for (let k = 1; k <= MR; k++) {
    const t = k / MR;
    shared((i) => {
      const o = outer(A[i], H.rz);
      const rho = bubRho(A[i]) * 0.86;   // matches the last fillet ring (k = 0.86)
      const ux = lerp(rho * Math.cos(A[i]), lip0U[i][0], t);
      const uy = lerp(rho * Math.sin(A[i]), lip0U[i][1], t);
      const uz = zsurf(ux, uy);
      push([lerp(o.x, lip0B[i][0], t), lerp(o.y, lip0B[i][1], t), H.c], [0, 0, 1], [ux, uy, uz], bubN(ux, uy, uz), yC);
    });
  }
  // rounded lip
  for (let l = 1; l <= NL; l++) {
    const phi = l / NL * Math.PI / 2, sn = Math.sin(phi), cs = Math.cos(phi), shade = lerp(1.0, 0.8, l / NL);
    dup((seg, s) => {
      const hb = holeB[s], mb = miterB[s], nb = segB[seg], hu = holeU[s], nu = nrmU[seg], ln = lipN[s];
      const uz = zsurf(lip0U[s][0], lip0U[s][1]) - PB.lip * (1 - cs);
      push(
        [P.cx + hb[0] + mb[0] * P.lip * (1 - sn), P.cy + hb[1] + mb[1] * P.lip * (1 - sn), H.c - P.lip * (1 - cs)],
        [-nb[0] * sn, -nb[1] * sn, cs],
        [P.cx + hu[0] + nu[0] * PB.lip * (1 - sn), P.cy + hu[1] + nu[1] * PB.lip * (1 - sn), uz],
        unit([-nu[0] * sn + ln[0] * cs, -nu[1] * sn + ln[1] * cs, ln[2] * cs]),
        tint(yel, shade));
    });
  }
  // recess wall
  dup((seg, s) => {
    const hb = holeB[s], nb = segB[seg], hu = holeU[s], nu = nrmU[seg];
    const hx = P.cx + hu[0], hy = P.cy + hu[1];
    push([P.cx + hb[0], P.cy + hb[1], H.c - (P.recess - P.rb)], [-nb[0], -nb[1], 0],
      [hx, hy, zsurf(hx, hy) - (PB.recess - PB.rb)], [-nu[0], -nu[1], 0], tint(yel, 0.7));
  });
  // fillet at the bottom of the wall
  for (const phi of [Math.PI / 4, Math.PI / 2]) {
    const sn = Math.sin(phi), cs = Math.cos(phi);
    dup((seg, s) => {
      const hb = holeB[s], mb = miterB[s], nb = segB[seg], hu = holeU[s], nu = nrmU[seg];
      const hx = P.cx + hu[0], hy = P.cy + hu[1];
      push(
        [P.cx + hb[0] - mb[0] * P.rb * (1 - cs), P.cy + hb[1] - mb[1] * P.rb * (1 - cs), H.c - P.recess + P.rb * (sn - 1)],
        [-nb[0] * cs, -nb[1] * cs, sn],
        [hx - nu[0] * PB.rb * (1 - cs), hy - nu[1] * PB.rb * (1 - cs), zsurf(hx, hy) - PB.recess + PB.rb * (sn - 1)],
        [-nu[0] * cs, -nu[1] * cs, sn],
        phi < 1 ? tint(yel, 0.7) : tint(pch, 0.8));
    });
  }
  // panel floor
  for (const sc of [0.955, 0.88, 0.72, 0.5, 0.26]) {
    const ao = 0.8 + 0.2 * smooth(0, 0.25, 1 - sc);
    shared((i) => {
      const hb = holeB[i], hu = holeU[i];
      const ux = P.cx + hu[0] * sc, uy = P.cy + hu[1] * sc, uz = zsurf(ux, uy);
      push([P.cx + hb[0] * sc, P.cy + hb[1] * sc, H.c - P.recess], [0, 0, 1], [ux, uy, uz - PB.recess], bubN(ux, uy, uz), tint(pch, ao));
    });
  }
  const ci = posB.length / 3;
  {
    const uz = zsurf(P.cx, P.cy);
    push([P.cx, P.cy, H.c - P.recess], [0, 0, 1], [P.cx, P.cy, uz - PB.recess], bubN(P.cx, P.cy, uz), pC);
  }

  // triangles
  const r0 = rings[0];
  for (let i = 0; i < N; i++) idx.push(0, r0.start + (i + 1) % N, r0.start + i);
  for (let k = 0; k < rings.length - 1; k++) connect(rings[k], rings[k + 1]);
  const rl = rings[rings.length - 1];
  for (let i = 0; i < N; i++) idx.push(rl.start + i, rl.start + (i + 1) % N, ci);

  const geo = new THREE.BufferGeometry();
  const bP = new Float32Array(posB), bN = new Float32Array(norB), uP = new Float32Array(posU), uN = new Float32Array(norU);
  geo.setAttribute('position', new THREE.BufferAttribute(bP.slice(), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(bN.slice(), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  geo.setIndex(idx);
  registerMorph(geo, bP, bN, uP, uN, new Float32Array(col), new Float32Array(colU));
  geo.boundingSphere = new THREE.Sphere(V3(), HEAD_R);
  return geo;
}

// Panel-floor surface for placing the face (head-centred coordinates), blended between modes.
function faceSurface(x, y, t, out) {
  const P = HEAD.panel, U2 = HEAD_BUB;
  const zb = HEAD.c - P.recess;
  const q = Math.pow(Math.abs(x / U2.a), U2.p) + Math.pow(Math.abs(y / U2.b), U2.p);
  const zs0 = U2.c * Math.pow(Math.max(0, 1 - q), 1 / U2.p);
  const zs = zs0 - U2.panel.recess;
  const nx = sgnpow(x / U2.a, U2.p - 1) / U2.a, ny = sgnpow(y / U2.b, U2.p - 1) / U2.b, nz = sgnpow(zs0 / U2.c, U2.p - 1) / U2.c;
  const l = Math.hypot(nx, ny, nz) || 1;
  out.z = lerp(zb, zs, t);
  out.nx = lerp(0, nx / l, t); out.ny = lerp(0, ny / l, t); out.nz = lerp(1, nz / l, t);
  const l2 = Math.hypot(out.nx, out.ny, out.nz) || 1;
  out.nx /= l2; out.ny /= l2; out.nz /= l2;
  return out;
}

// ── backpack strap: a ribbon that hugs the torso ──
function surfaceAlong(shape, d) {
  if (shape.p !== undefined) {
    const p = shape.p;
    const r = Math.pow(Math.pow(Math.abs(d.x / shape.a), p) + Math.pow(Math.abs(d.y / shape.b), p) + Math.pow(Math.abs(d.z / shape.c), p), -1 / p);
    const pt = d.clone().multiplyScalar(r);
    const n = V3(sgnpow(pt.x / shape.a, p - 1) / shape.a, sgnpow(pt.y / shape.b, p - 1) / shape.b, sgnpow(pt.z / shape.c, p - 1) / shape.c).normalize();
    return { p: pt, n };
  }
  const { a, b, c, r } = shape;
  let lo = 0, hi = Math.max(a, b, c) * 1.7;
  for (let i = 0; i < 28; i++) {
    const m = (lo + hi) / 2, x = d.x * m, y = d.y * m, z = d.z * m;
    const qx = x - clamp(x, -(a - r), a - r), qy = y - clamp(y, -(b - r), b - r), qz = z - clamp(z, -(c - r), c - r);
    if (Math.hypot(qx, qy, qz) - r < 0) lo = m; else hi = m;
  }
  const pt = d.clone().multiplyScalar((lo + hi) / 2);
  const n = V3(pt.x - clamp(pt.x, -(a - r), a - r), pt.y - clamp(pt.y, -(b - r), b - r), pt.z - clamp(pt.z, -(c - r), c - r));
  if (n.lengthSq() < 1e-12) n.copy(d);
  n.normalize();
  return { p: pt, n };
}
function makeStrap(side, torsoBox, torsoBub, ctrl, o = {}) {
  const M = 48, K = 10;
  const pts = new THREE.CatmullRomCurve3(ctrl.map((p) => V3(p[0] * side, p[1], p[2])), false, 'centripetal').getPoints(M - 1);
  const build = (shape, e, tw, tt) => {
    const gap = 0.003, pos = new Float32Array(M * K * 3), P = [], Nn = [];
    for (let s = 0; s < M; s++) {
      const hit = surfaceAlong(shape, pts[s].clone().normalize());
      P.push(hit.p.addScaledVector(hit.n, tt / 2 + gap)); Nn.push(hit.n);
    }
    for (let s = 0; s < M; s++) {
      const T = P[Math.min(M - 1, s + 1)].clone().sub(P[Math.max(0, s - 1)]).normalize();
      const N2 = Nn[s].clone().addScaledVector(T, -Nn[s].dot(T)).normalize();
      const Bn = new THREE.Vector3().crossVectors(T, N2);
      const taper = smooth(0, 0.06, s / (M - 1)) * smooth(1, 0.94, s / (M - 1));
      for (let k = 0; k < K; k++) {
        const ph = k / K * TAU;
        const v = P[s].clone().addScaledVector(Bn, sgnpow(Math.cos(ph), e) * tw / 2 * taper).addScaledVector(N2, sgnpow(Math.sin(ph), e) * tt / 2 * taper);
        pos.set([v.x, v.y, v.z], (s * K + k) * 3);
      }
    }
    return pos;
  };
  const boxPos = build(torsoBox, 0.5, o.w ?? 0.088, o.t ?? 0.036);
  const bubPos = build(torsoBub, 1.0, (o.w ?? 0.088) * 0.9, (o.t ?? 0.036) * 1.5);
  const index = [];
  for (let s = 0; s < M - 1; s++) for (let k = 0; k < K; k++) {
    const a = s * K + k, b = s * K + (k + 1) % K, c = (s + 1) * K + k, d = (s + 1) * K + (k + 1) % K;
    index.push(a, c, b, b, c, d);
  }
  const normals = (pos) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g.attributes.normal.array;
  };
  const boxNor = normals(boxPos).slice(), bubNor = normals(bubPos).slice();
  // make sure the ribbon faces outward
  {
    const s = Math.floor(M / 2) * K;
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < K; k++) { cx += boxPos[(s + k) * 3]; cy += boxPos[(s + k) * 3 + 1]; cz += boxPos[(s + k) * 3 + 2]; }
    cx /= K; cy /= K; cz /= K;
    const dot = boxNor[s * 3] * (boxPos[s * 3] - cx) + boxNor[s * 3 + 1] * (boxPos[s * 3 + 1] - cy) + boxNor[s * 3 + 2] * (boxPos[s * 3 + 2] - cz);
    if (dot < 0) { for (let i = 0; i < index.length; i += 3) { const t = index[i + 1]; index[i + 1] = index[i + 2]; index[i + 2] = t; } }
  }
  const finalBoxNor = normals(boxPos).slice(), finalBubNor = normals(bubPos).slice();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(boxPos.slice(), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(finalBoxNor.slice(), 3));
  geo.setIndex(index);
  registerMorph(geo, boxPos, finalBoxNor, bubPos, finalBubNor);
  geo.boundingSphere = new THREE.Sphere(V3(), 0.75);
  return geo;
}

// ── a soft band swept around a rounded-rectangle / superellipse outline (shirt hem) ──
function makeBand(box, bub) {
  const N = 72, K = 8;
  const build = (s) => {
    const pos = new Float32Array(N * K * 3);
    for (let i = 0; i < N; i++) {
      const th = i / N * TAU, dx = Math.cos(th), dy = Math.sin(th);
      let x, z, nx, nz;
      if (s.p !== undefined) {
        const r = Math.pow(Math.pow(Math.abs(dx / s.a), s.p) + Math.pow(Math.abs(dy / s.c), s.p), -1 / s.p);
        x = dx * r; z = dy * r;
        nx = sgnpow(dx / s.a, s.p - 1) / s.a; nz = sgnpow(dy / s.c, s.p - 1) / s.c;
      } else {
        const A = s.a, B = s.c, R = s.R, tx = A / Math.abs(dx), ty = B / Math.abs(dy), t = Math.min(tx, ty);
        x = dx * t; z = dy * t;
        if (Math.abs(x) > A - R && Math.abs(z) > B - R) {
          const cx = Math.sign(dx) * (A - R), cy = Math.sign(dy) * (B - R);
          const dc = dx * cx + dy * cy, tt = dc + Math.sqrt(Math.max(0, dc * dc - cx * cx - cy * cy + R * R));
          x = dx * tt; z = dy * tt; nx = (x - cx) / R; nz = (z - cy) / R;
        } else if (tx < ty) { nx = Math.sign(dx); nz = 0; } else { nx = 0; nz = Math.sign(dy); }
      }
      const l = Math.hypot(nx, nz) || 1;
      nx /= l; nz /= l;
      for (let k = 0; k < K; k++) {
        const ph = k / K * TAU;
        pos.set([x + nx * s.w * Math.cos(ph), s.y + s.h * Math.sin(ph), z + nz * s.w * Math.cos(ph)], (i * K + k) * 3);
      }
    }
    return pos;
  };
  const boxPos = build(box), bubPos = build(bub);
  const index = [];
  for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) {
    const a = i * K + k, b = i * K + (k + 1) % K, c = ((i + 1) % N) * K + k, d = ((i + 1) % N) * K + (k + 1) % K;
    index.push(a, c, b, b, c, d);
  }
  const normals = (pos) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g.attributes.normal.array;
  };
  const probe = normals(boxPos);
  const dot = probe[0] * boxPos[0] + probe[2] * boxPos[2];   // sample 0 sits on the +x side
  if (dot < 0) for (let i = 0; i < index.length; i += 3) { const t = index[i + 1]; index[i + 1] = index[i + 2]; index[i + 2] = t; }
  const boxNor = normals(boxPos).slice(), bubNor = normals(bubPos).slice();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(boxPos.slice(), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(boxNor.slice(), 3));
  geo.setIndex(index);
  registerMorph(geo, boxPos, boxNor, bubPos, bubNor);
  geo.boundingSphere = new THREE.Sphere(V3(), Math.hypot(box.a, box.c) + 0.1);
  return geo;
}

// ── face decals ──
function unitSphereGeo(flat, fil) {
  const g = makeBlob({ a: 1, b: 1, c: 1, r: 1 }, { a: 1, b: 1, c: 1, p: 2 }, { flat, fil });
  MORPHS.pop();
  return g;
}
function makeMouthGeo(M) {
  const n = 4 * 2 * M, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), idx = [];
  const cols = [COL.mouth, COL.teeth, COL.teeth, COL.tongue].map(C);
  for (let s = 0; s < 4; s++) for (let j = 0; j < M; j++) for (let k = 0; k < 2; k++) {
    const v = (s * M + j) * 2 + k;
    col[v * 3] = cols[s].r; col[v * 3 + 1] = cols[s].g; col[v * 3 + 2] = cols[s].b;
  }
  for (let s = 0; s < 4; s++) for (let j = 0; j < M - 1; j++) {
    const a = (s * M + j) * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(V3(), 3);
  return geo;
}
function makeBrowGeo(M) {
  const pos = new Float32Array(M * 2 * 3), idx = [];
  for (let j = 0; j < M - 1; j++) { const a = j * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, c, b, b, c, d); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(V3(), 3);
  return geo;
}
function makeBlushGeo(G) {
  const pos = new Float32Array((G + 1) * (G + 1) * 3), uv = new Float32Array((G + 1) * (G + 1) * 2), idx = [];
  for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) {
    const v = j * (G + 1) + i;
    uv[v * 2] = i / G; uv[v * 2 + 1] = j / G;
    if (i < G && j < G) idx.push(v, v + 1, v + G + 2, v, v + G + 2, v + G + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(V3(), 3);
  return geo;
}
function makeBlushTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 96;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(48, 48, 2, 48, 48, 47);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.62)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 96, 96);
  const tex = new THREE.CanvasTexture(cv);
  return tex;
}
