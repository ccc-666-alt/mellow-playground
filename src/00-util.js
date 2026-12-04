// ───────────────────────────── util ─────────────────────────────
const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
const sgnpow = (x, e) => (x < 0 ? -Math.pow(-x, e) : Math.pow(x, e));
const rand = (a, b) => a + Math.random() * (b - a);
const wrapAngle = (a) => { a %= TAU; return a < 0 ? a + TAU : a; };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (hex) => new THREE.Color(hex);
const $ = (sel) => document.querySelector(sel);
const Q = new URLSearchParams(location.search);   // debug switches: ?noAA ?noShadow ?noContact ?noFace ?noEnv ?noSheen

// Damped spring in Hz / damping-ratio terms. Sub-stepped so it stays stable at low frame rates.
class Spring {
  constructor(freq, zeta, x = 0) { this.w = freq * TAU; this.z = zeta; this.x = x; this.v = 0; this.target = x; }
  step(dt) {
    const n = Math.max(1, Math.ceil(dt * this.w / 0.3)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-this.w * this.w * (this.x - this.target) - 2 * this.z * this.w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  kick(v) { this.v += v; }
  snap(x) { this.x = x; this.target = x; this.v = 0; }
}
