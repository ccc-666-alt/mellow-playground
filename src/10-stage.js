// ───────────────────────────── stage ─────────────────────────────
const canvas = $('#stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !Q.has('noAA'), powerPreference: 'high-performance' });
} catch (err) {
  $('#fallback').hidden = false;
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 90);

// White studio: a very soft radial falloff reads as a seamless cyclorama.
(function makeBackdrop() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(256, 232, 30, 256, 256, 370);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.5, '#fcfcfd');
  grd.addColorStop(1, '#e9ecf1');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
})();

// Procedural softbox studio for reflections (jelly highlights, glossy eyes).
(function makeEnvironment() {
  const env = new THREE.Scene();
  const flat = (hex, k) => { const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); m.color.set(hex).multiplyScalar(k); return m; };
  const room = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 24), flat(0xffffff, 0.86));
  room.material.side = THREE.BackSide;
  env.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), flat(0xd9dce2, 0.8));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -6.9;
  env.add(floor);
  const softbox = (w, h, x, y, z, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), flat(0xffffff, k));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  softbox(7, 7, -6, 6, 5, 11);      // key, upper left front
  softbox(4, 9, 8, 2, 4, 4);        // fill, right
  softbox(10, 3, 0, 6.5, -7, 6);    // top back strip
  softbox(2.5, 7, -8, 1, -4, 3);    // kicker
  const pmrem = new THREE.PMREMGenerator(renderer);
  if (!Q.has('noEnv')) scene.environment = pmrem.fromScene(env, 0.03).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();
  env.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
})();

const hemi = new THREE.HemisphereLight(0xffffff, 0xe9e3da, 1.25);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight(0xfff2e0, 2.0);
keyLight.castShadow = !Q.has('noShadow');
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.bias = -0.0006;
keyLight.shadow.normalBias = 0.035;
keyLight.shadow.radius = 3.5;
{
  const sc = keyLight.shadow.camera;
  sc.left = -2.6; sc.right = 2.6; sc.top = 2.9; sc.bottom = -2.9; sc.near = 1; sc.far = 22;
}
scene.add(keyLight, keyLight.target);

const fillLight = new THREE.DirectionalLight(0xdfe9ff, 0.55);
fillLight.position.set(5, 2.6, 4);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xffffff, 1.15);
rimLight.position.set(2.6, 4.6, -6);
scene.add(rimLight);

const KEY_OFFSET = V3(-3.2, 4.4, 7.0);

// Soft contact shadow: top-down silhouette weighted by height, blurred, multiplied onto the floor.
const contact = (() => {
  const S = 6.4, RES = 512;
  const opts = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const rtA = new THREE.WebGLRenderTarget(RES, RES, opts);
  const rtB = new THREE.WebGLRenderTarget(RES, RES, opts);
  const cam = new THREE.OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, 0.1, 14);
  cam.up.set(0, 0, -1);
  cam.layers.set(1);

  const silhouette = new THREE.ShaderMaterial({
    uniforms: Object.assign({ uTint: { value: C(0x5d6377) }, uOpacity: { value: 1 } }, U),
    vertexShader: `
      ${DEFORM_PARS}
      varying float vH;
      void main() {
        vec3 w = mDeform((modelMatrix * vec4(position, 1.0)).xyz - uRootPos) + uRootPos;
        vH = w.y;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uTint; uniform float uOpacity; varying float vH;
      void main() {
        float near = 1.0 - smoothstep(0.0, 1.1, vH);          // crisp, dark contact under the feet
        float wide = 1.0 - smoothstep(0.5, 3.6, vH);          // faint ambient occlusion from the whole body
        float s = clamp(near * near * 0.50 + wide * 0.17, 0.0, 1.0) * uOpacity;
        gl_FragColor = vec4(mix(vec3(1.0), uTint, s), 1.0);
      }`,
    depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.MinEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });

  const blurMat = new THREE.ShaderMaterial({
    uniforms: { tMap: { value: null }, uStep: { value: new THREE.Vector2() } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tMap; uniform vec2 uStep; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tMap, vUv).rgb * 0.227027;
        c += (texture2D(tMap, vUv + uStep * 1.3846).rgb + texture2D(tMap, vUv - uStep * 1.3846).rgb) * 0.316216;
        c += (texture2D(tMap, vUv + uStep * 3.2308).rgb + texture2D(tMap, vUv - uStep * 3.2308).rgb) * 0.070270;
        gl_FragColor = vec4(c, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const fsScene = new THREE.Scene();
  const fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blurMat);
  fsQuad.frustumCulled = false;
  fsScene.add(fsQuad);
  const fsCam = new THREE.Camera();

  const floorMat = new THREE.ShaderMaterial({
    uniforms: { tMap: { value: rtA.texture } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tMap; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tMap, vUv).rgb;
        vec2 d = abs(vUv - 0.5) * 2.0;
        c = mix(c, vec3(1.0), smoothstep(0.8, 1.0, max(d.x, d.y)));
        gl_FragColor = vec4(c, 1.0);
      }`,
    depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(S, S), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.002;
  floor.renderOrder = -10;
  floor.frustumCulled = false;
  scene.add(floor);

  function blur(src, dst, sx, sy) {
    blurMat.uniforms.tMap.value = src.texture;
    blurMat.uniforms.uStep.value.set(sx / RES, sy / RES);
    renderer.setRenderTarget(dst);
    renderer.render(fsScene, fsCam);
  }

  function update(rootPos, lift) {
    const texel = S / RES;
    const cx = Math.round(rootPos.x / texel) * texel, cz = Math.round(rootPos.z / texel) * texel;
    cam.position.set(cx, 8, cz);
    cam.lookAt(cx, 0, cz);
    floor.position.x = cx; floor.position.z = cz;

    const bg = scene.background, ov = scene.overrideMaterial, auto = renderer.shadowMap.autoUpdate;
    scene.background = null;
    scene.overrideMaterial = silhouette;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(rtA);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear();
    renderer.render(scene, cam);
    scene.overrideMaterial = ov;
    scene.background = bg;
    renderer.shadowMap.autoUpdate = auto;

    const r = lerp(1.15, 3.2, sat(lift / 1.5));
    blur(rtA, rtB, r, 0); blur(rtB, rtA, 0, r);
    blur(rtA, rtB, r * 2.1, 0); blur(rtB, rtA, 0, r * 2.1);
    renderer.setRenderTarget(null);
  }

  return { update, silhouette, floor };
})();
