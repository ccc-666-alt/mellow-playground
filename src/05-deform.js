// ───────────────────────────── deformation ─────────────────────────────
// One soft body: every vertex of every part runs through the same character-space warp
// (lean / twist / squash-stretch anchored at the feet) and then a handful of local
// "deformers" (rubber pulls and poke dents). The same function exists in GLSL (for every
// material, the shadow pass and the contact-shadow pass) and in JS (for picking and so the
// held point can follow the pointer exactly).
const BODY_H = 3.5;
const MAX_DEF = 6;
const U = {
  uRootPos: { value: V3() },
  uWarp: { value: new THREE.Vector4(1, 1, 0, 0) },   // x: vertical scale, y: horizontal scale, z: twist
  uLean: { value: new THREE.Vector4(0, 0, 0, 0) },   // x: sideways lean, y: forward lean (top displacement)
  uDefN: { value: 0 },
  uDefC: { value: Array.from({ length: MAX_DEF }, () => new THREE.Vector4(0, 0, 0, 1)) },
  uDefO: { value: Array.from({ length: MAX_DEF }, () => new THREE.Vector4()) },
};
const warp = { sy: 1, sxz: 1, twist: 0, leanX: 0, leanZ: 0 };
const defs = [];   // live deformers: { c: Vector3 centre, o: Vector3 offset, r: radius }

const DEFORM_PARS = /* glsl */`
#define MAX_DEF ${MAX_DEF}
uniform vec3 uRootPos;
uniform vec4 uWarp;
uniform vec4 uLean;
uniform int uDefN;
uniform vec4 uDefC[MAX_DEF];
uniform vec4 uDefO[MAX_DEF];
vec3 mDeform(vec3 p) {
  float h = clamp(p.y / ${BODY_H.toFixed(3)}, 0.0, 1.6);
  float hh = h * h;
  p.x += uLean.x * hh;
  p.z += uLean.y * hh;
  p.y -= 0.6667 * dot(uLean.xy, uLean.xy) * h * hh / ${BODY_H.toFixed(3)};
  float tw = uWarp.z * h;
  float tc = cos(tw), ts = sin(tw);
  float px = tc * p.x + ts * p.z;
  p.z = -ts * p.x + tc * p.z;
  p.x = px;
  float w1 = smoothstep(0.0, 0.10, h);
  float w2 = smoothstep(0.02, 0.28, h);
  p.y *= mix(1.0, uWarp.x, w1);
  float b = mix(1.0, uWarp.y, w2);
  p.x *= b;
  p.z *= b;
  for (int i = 0; i < MAX_DEF; i++) {
    if (i >= uDefN) break;
    vec3 d = p - uDefC[i].xyz;
    float r = length(d) / uDefC[i].w;
    float w = max(0.0, 1.0 - r * r);
    p += uDefO[i].xyz * (w * w);
  }
  return p;
}
`;

const PROJECT_UNLIT = /* glsl */`
  vec3 mWorld = mDeform((modelMatrix * vec4(transformed, 1.0)).xyz - uRootPos) + uRootPos;
  vec4 mvPosition = viewMatrix * vec4(mWorld, 1.0);
  gl_Position = projectionMatrix * mvPosition;
`;

const PROJECT_LIT = /* glsl */`
  vec3 mCS = (modelMatrix * vec4(transformed, 1.0)).xyz - uRootPos;
  vec3 mDef = mDeform(mCS);
  vec3 mN = inverseTransformDirection(transformedNormal, viewMatrix);
  vec3 mT1 = normalize(abs(mN.y) < 0.95 ? cross(mN, vec3(0.0, 1.0, 0.0)) : cross(mN, vec3(1.0, 0.0, 0.0)));
  vec3 mT2 = cross(mN, mT1);
  vec3 mD1 = mDeform(mCS + mT1 * 0.02) - mDef;
  vec3 mD2 = mDeform(mCS + mT2 * 0.02) - mDef;
  mN = normalize(cross(mD1, mD2));
  transformedNormal = normalize(mat3(viewMatrix) * mN);
  #ifndef FLAT_SHADED
    vNormal = normalize(transformedNormal);
  #endif
  vec3 mWorld = mDef + uRootPos;
  vec4 mvPosition = viewMatrix * vec4(mWorld, 1.0);
  gl_Position = projectionMatrix * mvPosition;
`;

const WORLDPOS = /* glsl */`
  #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
    vec4 worldPosition = vec4(mWorld, 1.0);
  #endif
`;

function injectDeform(mat, lit) {
  mat.onBeforeCompile = (shader) => {
    for (const k in U) shader.uniforms[k] = U[k];
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + DEFORM_PARS)
      .replace('#include <project_vertex>', lit ? PROJECT_LIT : PROJECT_UNLIT)
      .replace('#include <worldpos_vertex>', WORLDPOS);
  };
  mat.customProgramCacheKey = () => (lit ? 'mellow-lit' : 'mellow-unlit');
  return mat;
}
const depthMat = injectDeform(new THREE.MeshDepthMaterial(), false);

// JS mirror of mDeform. Result in _dx/_dy/_dz (numbers, no allocation).
let _dx = 0, _dy = 0, _dz = 0;
function deformXYZ(x, y, z, withDefs = true) {
  const h = clamp(y / BODY_H, 0, 1.6), hh = h * h;
  x += warp.leanX * hh;
  z += warp.leanZ * hh;
  y -= 0.6667 * (warp.leanX * warp.leanX + warp.leanZ * warp.leanZ) * h * hh / BODY_H;
  const tw = warp.twist * h, tc = Math.cos(tw), ts = Math.sin(tw);
  const x1 = tc * x + ts * z;
  z = -ts * x + tc * z;
  x = x1;
  const w1 = smooth(0, 0.10, h), w2 = smooth(0.02, 0.28, h);
  y *= lerp(1, warp.sy, w1);
  const b = lerp(1, warp.sxz, w2);
  x *= b; z *= b;
  for (let i = 0; withDefs && i < defs.length; i++) {
    const d = defs[i], dx = x - d.c.x, dy = y - d.c.y, dz = z - d.c.z;
    const r2 = (dx * dx + dy * dy + dz * dz) / (d.r * d.r);
    if (r2 < 1) { const w = 1 - r2, k = w * w; x += d.o.x * k; y += d.o.y * k; z += d.o.z * k; }
  }
  _dx = x; _dy = y; _dz = z;
}
function deformCS(v, out) { deformXYZ(v.x, v.y, v.z); return out.set(_dx, _dy, _dz); }

function syncDeformUniforms(rootPos) {
  U.uRootPos.value.copy(rootPos);
  U.uWarp.value.set(warp.sy, warp.sxz, warp.twist, 0);
  U.uLean.value.set(warp.leanX, warp.leanZ, 0, 0);
  const n = Math.min(defs.length, MAX_DEF);
  U.uDefN.value = n;
  for (let i = 0; i < n; i++) {
    const d = defs[i];
    U.uDefC.value[i].set(d.c.x, d.c.y, d.c.z, d.r);
    U.uDefO.value[i].set(d.o.x, d.o.y, d.o.z, 0);
  }
}
