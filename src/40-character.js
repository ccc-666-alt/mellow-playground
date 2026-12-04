// ───────────────────────────── character ─────────────────────────────
const COL = {
  head: 0xf7e3a1, face: 0xf6c9a6, skin: 0xf6c9a6, earIn: 0xf1c88c,
  shirt: 0xa9d4f3, hem: 0x9fcdf0, shorts: 0x3f6bb8, sock: 0xfbfbfd, shoe: 0x2b2f3d, sole: 0xefe9dc, toe: 0xf6f2ea,
  pack: 0x52b26c, pocket: 0x6cc582, strap: 0x44995d,
  eye: 0x16161b, mouth: 0x4a1d24, tongue: 0xf28c8c, teeth: 0xffffff, brow: 0x4a3326, blush: 0xff7f95,
};

// Dimensions in character space: y up, feet on y = 0, +z towards the viewer.
const D = {
  neckY: 1.86, waistY: 1.3, shX: 0.53, shY: 1.74, hipX: 0.25, hipY: 1.22,
  arm1: 0.27, arm2: 0.26, leg1: 0.505, leg2: 0.5, ankleY: 0.22,
};
const TORSO = { y: 1.56, box: { a: 0.52, b: 0.34, c: 0.31, r: 0.18 }, bub: { a: 0.52, b: 0.36, c: 0.34, p: 2.5 } };
const STRAP_PTS = [
  [0.31, 0.22, -0.25], [0.31, 0.33, -0.06], [0.32, 0.24, 0.23], [0.32, 0.02, 0.31],
  [0.33, -0.20, 0.30], [0.46, -0.29, 0.17], [0.52, -0.30, -0.08], [0.40, -0.27, -0.27],
];

// ── materials: soft toy ⇄ jelly ──
const MATS = [];
function toyMaterial(hex, o = {}) {
  const base = C(hex);
  const m = new THREE.MeshPhysicalMaterial({
    color: base, roughness: o.rough ?? 0.82, metalness: 0,
    sheen: Q.has('noSheen') ? 0 : (o.sheen ?? 0.9), sheenRoughness: 0.5, sheenColor: base.clone().lerp(C(0xffffff), 0.6),
    envMapIntensity: 0.6, vertexColors: !!o.vertexColors,
  });
  const jc = C(o.jellyHex ?? hex), hsl = {};
  jc.getHSL(hsl);
  jc.setHSL(hsl.h, Math.min(1, hsl.s * 1.12 + 0.02), clamp(hsl.l, 0.1, 0.88));
  m.userData.toy = { color: base.clone(), roughness: m.roughness, sheen: m.sheen, env: 0.6 };
  m.userData.jelly = { color: jc, roughness: 0.09, transmission: o.transmission ?? 0.8, thickness: o.thickness ?? 0.55, env: 1.2, att: o.att ?? 1.8 };
  MATS.push(m);
  return injectDeform(m, true);
}
function applyBubble(t) {
  for (const m of MATS) {
    const a = m.userData.toy, b = m.userData.jelly;
    m.color.copy(a.color).lerp(b.color, t);
    m.roughness = lerp(a.roughness, b.roughness, t);
    m.sheen = lerp(a.sheen, 0, t);
    m.clearcoat = smooth(0.2, 1, t);
    m.clearcoatRoughness = 0.07;
    const tr = b.transmission * smooth(0.08, 0.9, t);
    if ((m.transmission > 0) !== (tr > 0)) m.needsUpdate = true;
    m.transmission = tr;
    m.thickness = b.thickness;
    m.attenuationColor.copy(b.color);
    m.attenuationDistance = b.att;
    m.envMapIntensity = lerp(a.env, b.env, t);
  }
}
const MAT = {
  head: toyMaterial(0xffffff, { vertexColors: true, jellyHex: COL.head, transmission: 0.76, thickness: 0.9, att: 2.6 }),
  skin: toyMaterial(COL.skin, { rough: 0.74 }),
  shirt: toyMaterial(COL.shirt), hem: toyMaterial(COL.hem),
  shorts: toyMaterial(COL.shorts, { rough: 0.78 }),
  sock: toyMaterial(COL.sock, { rough: 0.9 }),
  shoe: toyMaterial(COL.shoe, { rough: 0.5, sheen: 0.45 }),
  sole: toyMaterial(COL.sole, { rough: 0.7 }), toe: toyMaterial(COL.toe, { rough: 0.6 }),
  pack: toyMaterial(COL.pack), pocket: toyMaterial(COL.pocket), strap: toyMaterial(COL.strap, { rough: 0.7 }),
};
// the face is drawn after the jelly so it never shows up refracted inside the head
const eyeMat = injectDeform(new THREE.MeshPhysicalMaterial({ color: COL.eye, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.5, transparent: true }), true);
const decalMat = (o) => injectDeform(new THREE.MeshBasicMaterial(Object.assign({ toneMapped: false, side: THREE.DoubleSide, transparent: true }, o)), false);
const DECAL = {
  mouth: decalMat({ vertexColors: true }),
  brow: decalMat({ color: COL.brow }),
  blush: decalMat({ color: COL.blush, map: makeBlushTexture(), transparent: true, depthWrite: false, opacity: 0.5, side: THREE.FrontSide }),
  glint: decalMat({ color: 0xffffff }),
};

// ── parts ──
const root = new THREE.Group();
scene.add(root);
const P = {};
for (const n of ['hips', 'torso', 'head', 'upperArmL', 'upperArmR', 'foreArmL', 'foreArmR', 'handL', 'handR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR']) {
  const o = new THREE.Group();
  o.matrixAutoUpdate = false;
  root.add(o);
  P[n] = o;
}
const PICK = [];
function addMesh(parent, geo, mat, pick) {
  const m = new THREE.Mesh(geo, mat);
  m.matrixAutoUpdate = false;
  m.castShadow = true; m.receiveShadow = true;
  m.frustumCulled = false;
  m.layers.enable(1);
  m.customDepthMaterial = depthMat;
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  parent.add(m);
  if (pick) PICK.push(Object.assign({ mesh: m, part: parent, cache: null }, pick));
  return m;
}
const shift = (dy) => (p) => { p[1] += dy; };
const at = (m, x, y, z) => { m.matrix.makeTranslation(x, y, z); return m; };

// head + round bear ears
addMesh(P.head, buildHead(), MAT.head, { kind: 'head' });
{
  const earGeo = paint(makeBlob({ a: 0.2, b: 0.2, c: 0.12, p: 2.5 }, { a: 0.2, b: 0.2, c: 0.14, p: 2 }, { flat: 4, fil: 4 }), COL.head);
  const earInGeo = paint(makeBlob({ a: 0.105, b: 0.105, c: 0.03, p: 2.2 }, { a: 0.1, b: 0.1, c: 0.04, p: 2 }, { flat: 3, fil: 3 }), COL.earIn);
  for (const s of [-1, 1]) {
    const ear = addMesh(P.head, earGeo, MAT.head, { kind: 'head' });
    ear.matrix.makeRotationZ(-s * 0.16).setPosition(s * 0.49, HEAD.b + 0.085, -0.03);
    const inner = addMesh(P.head, earInGeo, MAT.head);
    inner.matrix.makeRotationZ(-s * 0.16).setPosition(s * 0.49, HEAD.b + 0.095, 0.078);
  }
}

// torso: shirt, hem, backpack, straps
{
  const TB = TORSO.box;
  // the shirt hangs like a tube: undo most of the bottom fillet so the hem stays wide over the shorts
  const shirtPost = (p) => {
    if (p[1] < -TB.b + TB.r) {
      const d = -TB.b + TB.r - p[1];
      const inset = TB.r - Math.sqrt(Math.max(0, TB.r * TB.r - d * d));
      p[0] *= TB.a / (TB.a - inset * 0.8);
      p[2] *= TB.c / (TB.c - inset * 0.8);
    }
  };
  at(addMesh(P.torso, makeBlob(TB, TORSO.bub, { flat: 6, fil: 5, post: shirtPost }), MAT.shirt, { kind: 'torso' }), 0, TORSO.y, 0);
  at(addMesh(P.torso, makeBand({ a: 0.497, c: 0.283, R: 0.2, y: -0.325, w: 0.02, h: 0.034 }, { a: 0.2, c: 0.15, p: 2.5, y: -0.33, w: 0.004, h: 0.004 }), MAT.hem, { kind: 'torso' }), 0, TORSO.y, 0);
  at(addMesh(P.torso, makeBlob({ a: 0.4, b: 0.33, c: 0.2, r: 0.15 }, { a: 0.4, b: 0.34, c: 0.215, p: 2.6 }, { flat: 5, fil: 4 }), MAT.pack, { kind: 'torso' }), 0, TORSO.y + 0.02, -0.5);
  at(addMesh(P.torso, makeBlob({ a: 0.27, b: 0.16, c: 0.08, r: 0.07 }, { a: 0.27, b: 0.165, c: 0.09, p: 2.4 }, { flat: 4, fil: 3 }), MAT.pocket, { kind: 'torso' }), 0, TORSO.y - 0.08, -0.715);
  at(addMesh(P.torso, new THREE.TorusGeometry(0.08, 0.024, 8, 18, Math.PI), MAT.strap, { kind: 'torso' }), 0, TORSO.y + 0.34, -0.48);
  for (const s of [-1, 1]) at(addMesh(P.torso, makeStrap(s, TORSO.box, TORSO.bub, STRAP_PTS, { w: 0.062, t: 0.032 }), MAT.strap, { kind: 'torso' }), 0, TORSO.y, 0);
}

// hips: shorts
{
  at(addMesh(P.hips, makeBlob({ a: 0.455, b: 0.175, c: 0.265, r: 0.14 }, { a: 0.455, b: 0.185, c: 0.28, p: 2.6 }, { flat: 5, fil: 4 }), MAT.shorts, { kind: 'torso' }), 0, 1.15, 0);
  for (const s of [-1, 1]) {
    at(addMesh(P.hips, makeBlob({ a: 0.175, b: 0.11, c: 0.175, r: 0.08 }, { a: 0.18, b: 0.115, c: 0.18, p: 2.4 }, { flat: 4, fil: 3 }), MAT.shorts, { kind: 'leg', limb: s > 0 ? 1 : 0, seg: 0 }), s * D.hipX, 1.06, 0);
  }
}

// arms
for (const s of [-1, 1]) {
  const S = s > 0 ? 'R' : 'L', i = s > 0 ? 1 : 0;
  addMesh(P['upperArm' + S], makeBlob({ a: 0.1, b: 0.155, c: 0.1, r: 0.1 }, { a: 0.108, b: 0.165, c: 0.108, p: 2.3 }, { flat: 2, fil: 4, post: shift(-D.arm1 / 2) }), MAT.skin, { kind: 'arm', limb: i, seg: 0 });
  addMesh(P['upperArm' + S], makeBlob({ a: 0.178, b: 0.16, c: 0.178, r: 0.16 }, { a: 0.183, b: 0.17, c: 0.183, p: 2 }, { flat: 3, fil: 4, post: shift(-0.015) }), MAT.shirt, { kind: 'arm', limb: i, seg: 0 });
  addMesh(P['foreArm' + S], makeBlob({ a: 0.095, b: 0.15, c: 0.095, r: 0.095 }, { a: 0.102, b: 0.16, c: 0.102, p: 2.3 }, { flat: 2, fil: 4, post: shift(-D.arm2 / 2) }), MAT.skin, { kind: 'arm', limb: i, seg: 1 });
  at(addMesh(P['hand' + S], makeBlob({ a: 0.118, b: 0.13, c: 0.1, r: 0.1 }, { a: 0.125, b: 0.135, c: 0.11, p: 2.1 }, { flat: 3, fil: 4 }), MAT.skin, { kind: 'arm', limb: i, seg: 1 }), 0, -0.08, 0);
  at(addMesh(P['hand' + S], makeBlob({ a: 0.05, b: 0.055, c: 0.05, r: 0.05 }, { a: 0.055, b: 0.057, c: 0.055, p: 2 }, { flat: 2, fil: 3 }), MAT.skin, { kind: 'arm', limb: i, seg: 1 }), -s * 0.088, -0.05, 0.045);
}

// legs
for (const s of [-1, 1]) {
  const S = s > 0 ? 'R' : 'L', i = s > 0 ? 1 : 0;
  addMesh(P['thigh' + S], makeBlob({ a: 0.13, b: 0.285, c: 0.13, r: 0.13 }, { a: 0.138, b: 0.295, c: 0.138, p: 2.3 }, { flat: 2, fil: 4, post: shift(-D.leg1 / 2) }), MAT.skin, { kind: 'leg', limb: i, seg: 0 });
  addMesh(P['shin' + S], makeBlob({ a: 0.118, b: 0.275, c: 0.118, r: 0.118 }, { a: 0.126, b: 0.285, c: 0.126, p: 2.3 }, { flat: 2, fil: 4, post: shift(-D.leg2 / 2) }), MAT.skin, { kind: 'leg', limb: i, seg: 1 });
  at(addMesh(P['shin' + S], makeBlob({ a: 0.132, b: 0.21, c: 0.132, r: 0.04 }, { a: 0.136, b: 0.215, c: 0.136, p: 3.2 }, { flat: 3, fil: 3 }), MAT.sock, { kind: 'leg', limb: i, seg: 1 }), 0, -(D.leg2 - 0.15), 0);
  at(addMesh(P['shin' + S], makeBlob({ a: 0.145, b: 0.035, c: 0.145, r: 0.032 }, { a: 0.147, b: 0.037, c: 0.147, p: 3 }, { flat: 3, fil: 3 }), MAT.sock, { kind: 'leg', limb: i, seg: 1 }), 0, -(D.leg2 - 0.345), 0);
  const flatSole = (p) => { if (p[1] < -0.085) p[1] = -0.085; };
  at(addMesh(P['foot' + S], makeBlob({ a: 0.165, b: 0.115, c: 0.285, r: 0.105 }, { a: 0.172, b: 0.12, c: 0.29, p: 2.6 }, { flat: 4, fil: 4, post: flatSole }), MAT.shoe, { kind: 'leg', limb: i, seg: 1 }), 0, -0.09, 0.075);
  at(addMesh(P['foot' + S], makeBlob({ a: 0.178, b: 0.032, c: 0.298, r: 0.03 }, { a: 0.18, b: 0.034, c: 0.3, p: 3 }, { flat: 4, fil: 3 }), MAT.sole, { kind: 'leg', limb: i, seg: 1 }), 0, -0.188, 0.075);
  at(addMesh(P['foot' + S], makeBlob({ a: 0.135, b: 0.078, c: 0.1, r: 0.078 }, { a: 0.138, b: 0.082, c: 0.105, p: 2.3 }, { flat: 3, fil: 3 }), MAT.toe, { kind: 'leg', limb: i, seg: 1 }), 0, -0.098, 0.275);
}

// ── face ──
const FACE = (() => {
  const eyeSphere = unitSphereGeo(4, 3);
  const dirs = eyeSphere.attributes.position.array, index = eyeSphere.userData.index;
  const mk = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.matrixAutoUpdate = false; m.frustumCulled = false;
    P.head.add(m);
    return m;
  };
  const eyeGeo = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dirs.length), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(dirs.length), 3));
    g.setIndex(index);
    g.boundingSphere = new THREE.Sphere(V3(), 3);
    return g;
  };
  const glintGeo = unitSphereGeo(2, 2);
  const f = {
    dirs,
    eyes: [mk(eyeGeo(), eyeMat), mk(eyeGeo(), eyeMat)],
    glints: [mk(glintGeo, DECAL.glint), mk(glintGeo, DECAL.glint)],
    brows: [mk(makeBrowGeo(14), DECAL.brow), mk(makeBrowGeo(14), DECAL.brow)],
    mouth: mk(makeMouthGeo(30), DECAL.mouth),
    blush: [mk(makeBlushGeo(8), DECAL.blush), mk(makeBlushGeo(8), DECAL.blush)],
  };
  f.blush.forEach((b) => { b.renderOrder = 3; });
  f.mouth.renderOrder = 4;
  f.glints.forEach((g) => { g.renderOrder = 2; });
  return f;
})();
