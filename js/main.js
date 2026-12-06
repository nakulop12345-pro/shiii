import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Hibiscus, PRESETS } from './hibiscus.js';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const loading = $('loading');

/* ---------- renderer ---------- */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
} catch (err) {
  loading.hidden = true;
  $('error').hidden = false;
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.setClearColor(0x000000, 1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

/* ---------- scene, camera, light ---------- */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
const HOME = { pos: new THREE.Vector3(3.2, 5.0, 10.2), target: new THREE.Vector3(0, 0.1, 0) };
camera.position.copy(HOME.pos);

// warm key from the front-right (casts the shadows)
const key = new THREE.DirectionalLight(0xffe8d0, 2.4);
key.position.set(5, 8, 7);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -9, near: 1, far: 30 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.04;
scene.add(key);

// rose-coloured back light: rims the petals and glows through them
const back = new THREE.DirectionalLight(0xff8fa8, 2.6);
back.position.set(-3, 6, -8);
scene.add(back);

// cool, faint fill so the shadow side is never dead black
const fill = new THREE.DirectionalLight(0x7f94ff, 0.45);
fill.position.set(-7, 2, 5);
scene.add(fill);

scene.add(new THREE.HemisphereLight(0xffeedd, 0x120a10, 0.12));

/* ---------- controls ---------- */
const controls = new OrbitControls(camera, canvas);
controls.target.copy(HOME.target);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.minDistance = 3;
controls.maxDistance = 26;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.9;
controls.update();

/* ---------- the flower ---------- */
const flower = new Hibiscus(renderer);
scene.add(flower.group);

/* ---------- drifting pollen dust ---------- */
const DUST = 260;
const dustPos = new Float32Array(DUST * 3);
const dustSpeed = new Float32Array(DUST);
const dustPhase = new Float32Array(DUST);
for (let i = 0; i < DUST; i++) {
  const r = 3 + Math.random() * 5;
  const a = Math.random() * Math.PI * 2;
  dustPos[i * 3] = Math.cos(a) * r * 0.9;
  dustPos[i * 3 + 1] = -3 + Math.random() * 10;
  dustPos[i * 3 + 2] = Math.sin(a) * r * 0.9;
  dustSpeed[i] = 0.03 + Math.random() * 0.08;
  dustPhase[i] = Math.random() * 6.28;
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const spriteCanvas = document.createElement('canvas');
spriteCanvas.width = spriteCanvas.height = 64;
{
  const g = spriteCanvas.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
}
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
  map: new THREE.CanvasTexture(spriteCanvas),
  color: 0xffd7b0,
  size: 0.07,
  transparent: true,
  opacity: 0.55,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
}));
dust.frustumCulled = false;
scene.add(dust);

/* ---------- post-processing: soft bloom ---------- */
const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.7, 0.88);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

/* ---------- UI state ---------- */
const state = {
  bloomAnim: true,
  bloomT: 0,
  bloomDuration: 7,
};
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const START_OPEN = 0.15;

const bloom = $('bloom');
const btnBloom = $('btnBloom');
const btnRotate = $('btnRotate');
const btnWind = $('btnWind');
const btnDew = $('btnDew');

function setPressed(btn, on) { btn.setAttribute('aria-pressed', String(on)); }

flower.setOpen(START_OPEN);

bloom.addEventListener('input', () => {
  state.bloomAnim = false;
  flower.setOpen(parseFloat(bloom.value));
});
btnBloom.addEventListener('click', () => {
  state.bloomAnim = true;
  state.bloomT = 0;
});
btnRotate.addEventListener('click', () => {
  controls.autoRotate = !controls.autoRotate;
  setPressed(btnRotate, controls.autoRotate);
});
btnWind.addEventListener('click', () => {
  const on = btnWind.getAttribute('aria-pressed') !== 'true';
  setPressed(btnWind, on);
  flower.setWind(on ? 1 : 0);
  if (!on) flower.group.rotation.set(0, 0, 0);
});
btnDew.addEventListener('click', () => {
  const on = btnDew.getAttribute('aria-pressed') !== 'true';
  setPressed(btnDew, on);
  flower.setDew(on);
});
$('btnReset').addEventListener('click', () => {
  camera.position.copy(HOME.pos);
  controls.target.copy(HOME.target);
  controls.update();
});
$('btnShot').addEventListener('click', () => {
  composer.render();
  const a = document.createElement('a');
  a.download = 'hibiscus.png';
  a.href = canvas.toDataURL('image/png');
  a.click();
});

// stop auto-rotate as soon as the visitor takes over
controls.addEventListener('start', () => {
  if (controls.autoRotate) {
    controls.autoRotate = false;
    setPressed(btnRotate, false);
  }
});

/* colour swatches */
const swatchWrap = $('swatches');
Object.entries(PRESETS).forEach(([name, p]) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.title = p.label;
  b.setAttribute('aria-label', p.label);
  b.setAttribute('aria-pressed', String(name === 'scarlet'));
  b.style.setProperty('--base', p.base);
  b.style.setProperty('--edge', p.edge);
  b.style.setProperty('--eye', p.eye);
  b.addEventListener('click', () => {
    swatchWrap.querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', 'true');
    flower.setPreset(name);
  });
  swatchWrap.appendChild(b);
});

/* ---------- touching petals ---------- */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function pick(ev) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(flower.petalMeshes, false)[0];
  return hit ? hit.object.userData.petalIndex : -1;
}
let down = null;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', (e) => {
  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) {
    const i = pick(e);
    if (i >= 0) flower.poke(i);
  }
  down = null;
});
let lastMove = 0;
canvas.addEventListener('pointermove', (e) => {
  const now = performance.now();
  if (e.buttons || now - lastMove < 60) return;
  lastMove = now;
  canvas.style.cursor = pick(e) >= 0 ? 'pointer' : 'grab';
});

/* ---------- resize ---------- */
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  composer.setSize(w, h);
  camera.aspect = w / h;
  // keep the whole bloom in frame on narrow / portrait screens
  camera.fov = w / h < 0.8 ? 52 : 35;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

/* ---------- loop ---------- */
const clock = new THREE.Clock();
let first = true;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (state.bloomAnim) {
    state.bloomT += dt;
    const k = Math.min(1, state.bloomT / state.bloomDuration);
    const o = START_OPEN + (1 - START_OPEN) * ease(k);
    flower.setOpen(o);
    bloom.value = o;
    if (k >= 1) state.bloomAnim = false;
  }

  flower.update(dt, t);
  controls.update();
  camera.updateMatrixWorld();
  flower.setBackLight(back.position, camera);

  for (let i = 0; i < DUST; i++) {
    dustPos[i * 3 + 1] += dustSpeed[i] * dt;
    dustPos[i * 3] += Math.sin(t * 0.3 + dustPhase[i]) * 0.1 * dt;
    if (dustPos[i * 3 + 1] > 7) dustPos[i * 3 + 1] = -3;
  }
  dustGeo.attributes.position.needsUpdate = true;

  composer.render();

  if (first) {
    first = false;
    loading.classList.add('done');
    setTimeout(() => loading.remove(), 1000);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
