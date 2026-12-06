import * as THREE from 'three';
import { Surface, sstep } from './surface.js';
import { createPetalTextures, createLeafTextures } from './textures.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;

export const PRESETS = {
  scarlet: { label: 'Scarlet', base: '#d1132a', edge: '#e8333f', eye: '#4a040d', sheen: '#ff8a96' },
  rose:    { label: 'Rose',    base: '#ec4f93', edge: '#f78fba', eye: '#7d0b3d', sheen: '#ffc2dc' },
  sunset:  { label: 'Sunset',  base: '#ff7417', edge: '#ffa84d', eye: '#9c0f1d', sheen: '#ffd2a0' },
  golden:  { label: 'Golden',  base: '#ffcb1f', edge: '#ffe26b', eye: '#a8102a', sheen: '#fff2b0' },
  blush:   { label: 'Blush',   base: '#f9e4ea', edge: '#ffffff', eye: '#b3144f', sheen: '#ffffff' },
  magenta: { label: 'Magenta', base: '#a8157a', edge: '#d03fa6', eye: '#35031f', sheen: '#f2a0dc' },
};

/* ---------- outline profiles ---------- */
const petalWidth = (u) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 1.55))), 0.55);
const sepalWidth = (u) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.65))), 0.8) * (1 - 0.4 * u);
const bractWidth = (u) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.5))), 1.0);
const leafWidth = (u) => {
  const s = Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.8)));
  const body = Math.pow(s, 0.85) * (1 - 0.35 * u * u);
  const saw = (u * 26) % 1;
  const serr = 1 + 0.07 * saw * sstep(0.2, 0.45, u) * (1 - sstep(0.92, 1, u));
  return body * serr;
};

/* ---------- tapered tube with vertex colours ---------- */
function taperedTube(curve, segs, radial, radiusFn) {
  const frames = curve.computeFrenetFrames(segs, false);
  const nV = radial + 1;
  const count = (segs + 1) * nV;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const ts = new Float32Array(count);
  const col = new Float32Array(count * 3);
  const index = [];
  const p = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const rad = radiusFn(t);
    for (let j = 0; j < nV; j++) {
      const a = (j / radial) * TAU;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const dx = N.x * cs + B.x * sn;
      const dy = N.y * cs + B.y * sn;
      const dz = N.z * cs + B.z * sn;
      const k = i * nV + j;
      pos[k * 3] = p.x + dx * rad;
      pos[k * 3 + 1] = p.y + dy * rad;
      pos[k * 3 + 2] = p.z + dz * rad;
      nor[k * 3] = dx; nor[k * 3 + 1] = dy; nor[k * 3 + 2] = dz;
      uv[k * 2] = j / radial;
      uv[k * 2 + 1] = t;
      ts[k] = t;
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * nV + j;
      const b = a + 1;
      const c = a + nV;
      const d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geometry.setIndex(index);

  const tmp = new THREE.Color();
  const setColors = (fn) => {
    for (let k = 0; k < count; k++) {
      fn(ts[k], tmp);
      col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
    }
    geometry.attributes.color.needsUpdate = true;
  };
  return { geometry, setColors, frames };
}

/* ======================================================================= */

export class Hibiscus {
  constructor(renderer) {
    this.renderer = renderer;
    this.open = 0.15;
    this.wind = 0;
    this.time = 0;
    this.presetName = 'scarlet';
    this._dirty = true;

    // pivot sits at the bottom of the stem so breeze sways the whole plant
    this.group = new THREE.Group();
    this.group.position.y = -5.1;
    this.root = new THREE.Group();
    this.root.position.y = 5.1;
    this.root.rotation.x = 0.28;
    this.group.add(this.root);

    this._buildMaterials();
    this._buildPetals();
    this._buildCalyx();
    this._buildColumn();
    this._buildStem();
    this._buildLeaves();
    this._buildDew();

    this.setPreset('scarlet');
    this._rebuild();
  }

  /* ---------------- materials ---------------- */
  _buildMaterials() {
    const preset = PRESETS.scarlet;
    this.petalTex = createPetalTextures(this.renderer, preset);
    this.leafTex = createLeafTextures(this.renderer);

    // light that shines THROUGH thin petals / leaves (view-space direction to the back light)
    this.uBackDir = { value: new THREE.Vector3(0, 0, 1) };
    this.uBackCol = { value: new THREE.Color(1.0, 0.6, 0.6) };
    const translucent = (mat, strength) => {
      const S = strength.toFixed(2);
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uBackDir = this.uBackDir;
        shader.uniforms.uBackCol = this.uBackCol;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uBackDir;\nuniform vec3 uBackCol;')
          .replace('#include <opaque_fragment>', `
            {
              float bk = clamp(-dot(normal, normalize(uBackDir)), 0.0, 1.0);
              float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.0);
              vec3 tint = diffuseColor.rgb * 1.5 + vec3(0.03, 0.0, 0.01);
              outgoingLight += tint * uBackCol * (pow(bk, 1.4) * ${S} + fres * bk * ${S} * 0.6);
            }
            #include <opaque_fragment>`);
      };
      mat.customProgramCacheKey = () => 'translucent' + S;
    };

    this.petalMat = new THREE.MeshPhysicalMaterial({
      map: this.petalTex.map,
      bumpMap: this.petalTex.bump,
      bumpScale: 2.2,
      roughness: 0.5,
      metalness: 0,
      sheen: 1,
      sheenRoughness: 0.35,
      sheenColor: new THREE.Color(preset.sheen),
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.petalTex.map,
      emissiveIntensity: 0.1,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide,
      shadowSide: THREE.DoubleSide,
    });
    translucent(this.petalMat, 1.1);

    this.leafMat = new THREE.MeshPhysicalMaterial({
      map: this.leafTex.map,
      bumpMap: this.leafTex.bump,
      bumpScale: 1.2,
      color: 0xcfe8b8,
      roughness: 0.38,
      clearcoat: 0.35,
      clearcoatRoughness: 0.4,
      side: THREE.DoubleSide,
      shadowSide: THREE.DoubleSide,
      envMapIntensity: 0.45,
    });
    translucent(this.leafMat, 0.5);

    this.sepalMat = new THREE.MeshStandardMaterial({
      map: this.leafTex.map,
      color: 0xc9e0a0,
      roughness: 0.5,
      side: THREE.DoubleSide,
      shadowSide: THREE.DoubleSide,
      envMapIntensity: 0.4,
    });
    translucent(this.sepalMat, 0.5);

    this.columnMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.38,
      sheen: 0.6,
      sheenColor: new THREE.Color(0xffd0d8),
      clearcoat: 0.3,
      clearcoatRoughness: 0.35,
      envMapIntensity: 0.6,
    });

    this.stemMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, envMapIntensity: 0.4 });
  }

  /** world-space direction towards the back light */
  setBackLight(dirWorld, camera) {
    this.uBackDir.value.copy(dirWorld).normalize().transformDirection(camera.matrixWorldInverse);
  }

  /* ---------------- petals ---------------- */
  _buildPetals() {
    this.petals = [];
    this.petalMeshes = [];
    for (let i = 0; i < 5; i++) {
      const surf = new Surface({
        L: 2.5 * (0.96 + 0.06 * Math.sin(i * 2.3)),
        W: 1.1 * (0.94 + 0.1 * Math.cos(i * 1.7)),
        widthFn: petalWidth,
        segsU: 64, segsV: 52,
        angle: (i / 5) * TAU + 0.08 * Math.sin(i * 2.1),
        r0: 0.12 + i * 0.004,
        h0: -0.05 + i * 0.005,
        seed: i * 1.7 + 0.3,
      });
      const mesh = new THREE.Mesh(surf.geometry, this.petalMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.userData.petalIndex = i;
      this.root.add(mesh);
      this.petals.push({ surf, mesh, wobble: 0 });
      this.petalMeshes.push(mesh);
    }
  }

  _petalDyn(i) {
    const o = this.open;
    const t = this.time;
    const p = this.petals[i];
    const flutter = this.wind * 0.05 * Math.sin(t * 1.4 + i * 1.3);
    const wob = p.wobble * 0.16 * Math.sin(t * 15 + i);
    const k = smoothO(o);
    return {
      phi0: lerp(0.08, 0.45, o),
      phi1: lerp(0.18, 1.7, o) + (i % 2 ? 0.04 : -0.03) + flutter + wob,
      phiPow: lerp(1.45, 1.0, o),
      kappa: lerp(1.25, 0.26, k) * (0.96 + 0.02 * i),
      ruffle: lerp(0.03, 0.12, o) * (0.88 + 0.07 * i),
      twist: lerp(0.3, 0.15, o),
      corr: 0.02,
      phase: t * 0.6 * this.wind + p.wobble * Math.sin(t * 18) * 0.9,
    };
  }

  /* ---------------- calyx ---------------- */
  _buildCalyx() {
    this.sepals = [];
    for (let i = 0; i < 5; i++) {
      const surf = new Surface({
        L: 1.1, W: 0.4, widthFn: sepalWidth,
        segsU: 22, segsV: 10,
        angle: ((i + 0.5) / 5) * TAU,
        r0: 0.2, h0: -0.9, seed: i,
      });
      const mesh = new THREE.Mesh(surf.geometry, this.sepalMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.sepals.push(surf);
    }

    this.bracts = [];
    for (let i = 0; i < 6; i++) {
      const surf = new Surface({
        L: 0.8, W: 0.045, widthFn: bractWidth,
        segsU: 14, segsV: 4,
        angle: (i / 6) * TAU + 0.2,
        r0: 0.17, h0: -1.0, seed: i * 3,
      });
      const mesh = new THREE.Mesh(surf.geometry, this.sepalMat);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.bracts.push(surf);
    }

    const profile = [
      [0.001, -1.14], [0.09, -1.1], [0.17, -0.97], [0.24, -0.72],
      [0.285, -0.45], [0.275, -0.22], [0.2, -0.05],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const cup = new THREE.Mesh(
      new THREE.LatheGeometry(profile, 40),
      new THREE.MeshStandardMaterial({ color: 0x6b8f3a, roughness: 0.5, side: THREE.DoubleSide, envMapIntensity: 0.6 })
    );
    cup.castShadow = true;
    cup.receiveShadow = true;
    this.root.add(cup);
  }

  /* ---------------- staminal column ---------------- */
  _buildColumn() {
    this.columnGroup = new THREE.Group();
    this.root.add(this.columnGroup);

    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const curve = new THREE.CatmullRomCurve3([
      V(0, -0.2, 0), V(0.02, 0.6, 0), V(0.15, 1.4, 0.02), V(0.38, 2.1, 0), V(0.62, 2.6, -0.03),
    ]);
    this.colCurve = curve;
    const radiusFn = (t) => {
      const r = 0.05 - 0.009 * t;
      const cap = Math.max(0, (t - 0.96) / 0.04);
      return r * Math.sqrt(Math.max(0, 1 - cap * cap));
    };
    const tube = taperedTube(curve, 90, 14, radiusFn);
    this.columnTube = tube;
    const col = new THREE.Mesh(tube.geometry, this.columnMat);
    col.castShadow = true;
    col.receiveShadow = true;
    col.frustumCulled = false;
    this.columnGroup.add(col);

    // anthers + filaments
    const frames = tube.frames;
    const segs = 90;
    const COUNT = 96;
    const antherGeo = new THREE.IcosahedronGeometry(1, 2);
    const ap = antherGeo.attributes.position;
    for (let k = 0; k < ap.count; k++) {
      const x = ap.getX(k), y = ap.getY(k), z = ap.getZ(k);
      const f = 1 + 0.16 * Math.sin(x * 9) * Math.cos(y * 11 + z * 7) + 0.06 * Math.sin(z * 17 + x * 5);
      ap.setXYZ(k, x * f, y * f, z * f);
    }
    antherGeo.computeVertexNormals();
    const antherMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.85, flatShading: true,
      emissive: new THREE.Color(0xb86d00), emissiveIntensity: 0.3,
    });
    const filGeo = new THREE.CylinderGeometry(0.005, 0.008, 1, 5);
    const filMat = new THREE.MeshStandardMaterial({ color: 0xf3d4d4, roughness: 0.6 });

    const anthers = new THREE.InstancedMesh(antherGeo, antherMat, COUNT);
    const fils = new THREE.InstancedMesh(filGeo, filMat, COUNT);
    anthers.castShadow = fils.castShadow = true;
    anthers.frustumCulled = fils.frustumCulled = false;

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const pt = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const T = new THREE.Vector3();
    const c1 = new THREE.Color(0xe39a10);
    const c2 = new THREE.Color(0xffd23a);
    const tmpC = new THREE.Color();

    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    for (let n = 0; n < COUNT; n++) {
      const t = 0.45 + 0.5 * ((n + rnd() * 0.8) / COUNT);
      const idx = Math.min(segs, Math.round(t * segs));
      curve.getPointAt(t, pt);
      const N = frames.normals[idx];
      const B = frames.binormals[idx];
      T.copy(frames.tangents[idx]);
      const a = rnd() * TAU;
      dir.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
      const rc = 0.05 - 0.009 * t;
      const fl = 0.07 + rnd() * 0.07;

      // filament
      const mid = pt.clone().addScaledVector(dir, rc + fl * 0.5);
      q.setFromUnitVectors(up, dir);
      sc.set(1, fl, 1);
      m.compose(mid, q, sc);
      fils.setMatrixAt(n, m);

      // anther
      const ctr = pt.clone().addScaledVector(dir, rc + fl + 0.012).addScaledVector(T, 0.012);
      e.set(rnd() * TAU, rnd() * TAU, rnd() * TAU);
      q.setFromEuler(e);
      const s = 0.9 + rnd() * 0.4;
      sc.set(0.03 * s, 0.018 * s, 0.018 * s);
      m.compose(ctr, q, sc);
      anthers.setMatrixAt(n, m);
      anthers.setColorAt(n, tmpC.copy(c1).lerp(c2, rnd()));
    }
    this.columnGroup.add(fils, anthers);

    // five-lobed stigma
    const tipPt = curve.getPointAt(1);
    const tN = frames.normals[segs];
    const tB = frames.binormals[segs];
    const tT = frames.tangents[segs];
    const stigmaMat = new THREE.MeshPhysicalMaterial({ color: 0x9b0f1f, roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    const lobeGeo = new THREE.SphereGeometry(0.048, 14, 10);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      const d = tN.clone().multiplyScalar(Math.cos(a)).addScaledVector(tB, Math.sin(a));
      const lobe = new THREE.Mesh(lobeGeo, stigmaMat);
      lobe.position.copy(tipPt).addScaledVector(d, 0.05).addScaledVector(tT, 0.03);
      lobe.scale.set(1, 1.15, 1);
      lobe.castShadow = true;
      this.columnGroup.add(lobe);
    }
    const crown = new THREE.Mesh(lobeGeo, stigmaMat);
    crown.position.copy(tipPt).addScaledVector(tT, 0.06);
    crown.castShadow = true;
    this.columnGroup.add(crown);
  }

  _colorColumn(eyeHex) {
    const eye = new THREE.Color(eyeHex);
    const mid = new THREE.Color(0xe9a4ae);
    const top = new THREE.Color(0xfbe3df);
    this.columnTube.setColors((t, out) => {
      if (t < 0.3) out.copy(eye);
      else if (t < 0.6) out.copy(eye).lerp(mid, sstep(0.3, 0.6, t));
      else out.copy(mid).lerp(top, sstep(0.6, 0.95, t));
    });
  }

  /* ---------------- stem & leaves ---------------- */
  _buildStem() {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    this.stemCurve = new THREE.CatmullRomCurve3([
      V(0, -1.05, 0), V(0.04, -1.9, 0.12), V(-0.1, -3.0, 0.3), V(0.0, -4.2, 0.35), V(0.08, -5.1, 0.2),
    ]);
    const tube = taperedTube(this.stemCurve, 60, 10, (t) => 0.065 + 0.04 * t);
    const top = new THREE.Color(0x6e8f3a);
    const bot = new THREE.Color(0x6a5530);
    tube.setColors((t, out) => out.copy(top).lerp(bot, sstep(0.2, 1, t)));
    const mesh = new THREE.Mesh(tube.geometry, this.stemMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.root.add(mesh);
  }

  _buildLeaves() {
    this.leaves = [];
    const spots = [
      { t: 0.3, a: 0.5, s: 1.0 },
      { t: 0.55, a: 3.3, s: 0.9 },
      { t: 0.8, a: 5.1, s: 0.78 },
    ];
    spots.forEach((sp, k) => {
      const surf = new Surface({
        L: 3.0 * sp.s, W: 1.05 * sp.s, widthFn: leafWidth,
        segsU: 36, segsV: 20, angle: sp.a, fold: 0.12, seed: k * 5,
      });
      const mesh = new THREE.Mesh(surf.geometry, this.leafMat);
      mesh.position.copy(this.stemCurve.getPointAt(sp.t));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.leaves.push({ surf, k });
    });
  }

  /* ---------------- dew drops ---------------- */
  _buildDew() {
    this.dewGroup = new THREE.Group();
    this.root.add(this.dewGroup);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.02, metalness: 0,
      transmission: 1, thickness: 0.12, ior: 1.33,
      envMapIntensity: 1.6, specularIntensity: 1,
    });
    const geo = new THREE.SphereGeometry(1, 20, 14);
    this.drops = [];
    let seed = 21;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let n = 0; n < 26; n++) {
      const petal = Math.floor(rnd() * 5);
      const surf = this.petals[petal].surf;
      const i = Math.floor((0.3 + rnd() * 0.55) * surf.cfg.segsU);
      const j = Math.floor((0.5 + (rnd() - 0.5) * 0.9) * surf.cfg.segsV);
      const radius = 0.022 + rnd() * 0.032;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData = { surf, i, j, radius };
      mesh.scale.setScalar(radius);
      this.dewGroup.add(mesh);
      this.drops.push(mesh);
    }
  }

  setDew(on) { this.dewGroup.visible = on; }

  /* ---------------- control ---------------- */
  setPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    this.presetName = name;
    this.petalTex.repaint(p);
    this.petalMat.sheenColor.set(p.sheen);
    this._colorColumn(p.eye);
  }

  setOpen(o) {
    this.open = Math.min(1, Math.max(0.1, o));
    this._dirty = true;
  }

  setWind(w) { this.wind = w; this._dirty = true; }

  poke(petalIndex) {
    const n = this.petals.length;
    this.petals[petalIndex].wobble = 1;
    this.petals[(petalIndex + 1) % n].wobble = Math.max(this.petals[(petalIndex + 1) % n].wobble, 0.35);
    this.petals[(petalIndex + n - 1) % n].wobble = Math.max(this.petals[(petalIndex + n - 1) % n].wobble, 0.35);
  }

  /* ---------------- per-frame ---------------- */
  update(dt, time) {
    this.time = time;
    let dirty = this._dirty;
    for (const p of this.petals) {
      if (p.wobble > 0) {
        p.wobble = p.wobble < 0.004 ? 0 : p.wobble * Math.exp(-dt * 2.2);
        dirty = true;
      }
    }
    if (this.wind > 0) dirty = true;

    // swaying
    const w = this.wind;
    this.group.rotation.z = Math.sin(time * 0.8) * 0.03 * w;
    this.group.rotation.x = Math.cos(time * 0.6) * 0.022 * w;

    if (dirty) {
      this._rebuild();
      this._dirty = false;
    }
  }

  _rebuild() {
    const o = this.open;
    for (let i = 0; i < this.petals.length; i++) {
      this.petals[i].surf.update(this._petalDyn(i));
    }
    for (const s of this.sepals) {
      s.update({ phi0: 0.1 + 0.08 * o, phi1: 0.3 + 0.3 * o, phiPow: 1.3, kappa: 1.1 });
    }
    for (const b of this.bracts) {
      b.update({ phi0: 0.5, phi1: 0.95, phiPow: 1.2, kappa: 0 });
    }
    for (const lf of this.leaves) {
      const flutter = this.wind * 0.06 * Math.sin(this.time * 1.1 + lf.k);
      lf.surf.update({ phi0: 0.95, phi1: 2.0 + flutter, phiPow: 1.3, kappa: 0.22, corr: 0.01 });
    }

    const s = lerp(0.5, 1, sstep(0.1, 0.8, o));
    this.columnGroup.scale.setScalar(s);

    // dew
    const P = new THREE.Vector3();
    const N = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const d of this.drops) {
      const { surf, i, j, radius } = d.userData;
      surf.sample(i, j, P, N);
      if (N.y < 0) N.negate();
      N.normalize();
      d.position.copy(P).addScaledVector(N, radius * 0.35);
      d.quaternion.setFromUnitVectors(up, N);
      d.scale.set(radius, radius * 0.62, radius);
    }
  }
}

function smoothO(o) {
  const t = Math.min(1, Math.max(0, (o - 0.1) / 0.9));
  return t * t * (3 - 2 * t);
}
