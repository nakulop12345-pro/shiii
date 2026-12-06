import * as THREE from 'three';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const sstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

function hash(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function vnoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct) {
  let a = 0.5, f = 1, s = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x * f + i * 13.7, y * f + i * 5.3);
    norm += a;
    f *= 2.03;
    a *= 0.5;
  }
  return s / norm;
}
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Procedural petal colour + bump maps (texture V: base -> tip, U: across).
 * Colour: feathered star-shaped eye with a soft halo, fanned veins, mottling, crepe grain.
 * Bump:   anisotropic crepe wrinkles + raised veins.
 */
export function createPetalTextures(renderer, preset) {
  const W = 768;
  const H = 1152;

  const cMap = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  cMap.width = cBump.width = W;
  cMap.height = cBump.height = H;

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(cBump);

  const aniso = renderer.capabilities.getMaxAnisotropy();
  map.anisotropy = aniso;
  bump.anisotropy = aniso;

  const ctxM = cMap.getContext('2d');
  const ctxB = cBump.getContext('2d');
  const imgM = ctxM.createImageData(W, H);
  const imgB = ctxB.createImageData(W, H);
  let bumpDone = false;

  function paint(p) {
    const base = hexToRgb(p.base);
    const edge = hexToRgb(p.edge);
    const eyeC = hexToRgb(p.eye);
    const dM = imgM.data;
    const dB = imgB.data;
    const wantBump = !bumpDone;

    for (let py = 0; py < H; py++) {
      const t = 1 - py / (H - 1);
      for (let px = 0; px < W; px++) {
        const s = (px / (W - 1)) * 2 - 1;
        const as = Math.abs(s);
        const ang = Math.atan2(s * 0.55, t + 0.05);

        const warp = fbm(t * 3 + 1.3, s * 3 + 4.1, 2);
        const n1 = vnoise(t * 5 + 3.1, s * 5 + 7.7);
        const grain = vnoise(t * 110, s * 70);

        const vein = 1 - sstep(0, 0.22, Math.abs(Math.sin(ang * 26 + warp * 3.0)));
        const fine = 1 - sstep(0, 0.28, Math.abs(Math.sin(ang * 70 + warp * 5 + n1 * 2)));

        const edgeT = 0.25 + 0.09 * Math.sin(ang * 15 + warp * 4) + 0.07 * (n1 - 0.5);
        const eye = 1 - sstep(edgeT - 0.13, edgeT + 0.03, t);
        const halo = 1 - sstep(edgeT - 0.02, edgeT + 0.26, t);
        const edgeMix = sstep(0.5, 1, t) * 0.5 + sstep(0.6, 1, as) * 0.18;

        const veinFade = 0.3 + 0.7 * sstep(0.08, 0.5, t);
        const shade =
          (1 - 0.22 * vein * veinFade * (1 - eye * 0.6)) *
          (1 - 0.07 * fine) *
          (0.93 + 0.12 * grain) *
          (0.92 + 0.16 * warp) *
          (0.5 + 0.5 * sstep(0, 0.1, t));

        const k = (py * W + px) * 4;
        for (let c = 0; c < 3; c++) {
          const body = mix(base[c], edge[c], edgeMix) * (1 - 0.22 * halo);
          dM[k + c] = clamp01(mix(body, eyeC[c], eye) * shade) * 255;
        }
        dM[k + 3] = 255;

        if (wantBump) {
          const crepe = fbm(t * 48, s * 120, 3);
          const b = clamp01(
            0.5 + 0.34 * (crepe - 0.5) - 0.3 * vein * sstep(0.05, 0.4, t) - 0.08 * fine + 0.1 * (grain - 0.5)
          );
          dB[k] = dB[k + 1] = dB[k + 2] = b * 255;
          dB[k + 3] = 255;
        }
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    map.needsUpdate = true;
    if (wantBump) {
      ctxB.putImageData(imgB, 0, 0);
      bump.needsUpdate = true;
      bumpDone = true;
    }
  }

  paint(preset);
  return { map, bump, repaint: paint };
}

/** Procedural leaf colour + bump: midrib and sweeping lateral veins. */
export function createLeafTextures(renderer) {
  const W = 256;
  const H = 512;
  const cMap = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  cMap.width = cBump.width = W;
  cMap.height = cBump.height = H;
  const ctxM = cMap.getContext('2d');
  const ctxB = cBump.getContext('2d');
  const imgM = ctxM.createImageData(W, H);
  const imgB = ctxB.createImageData(W, H);

  for (let py = 0; py < H; py++) {
    const t = 1 - py / (H - 1);
    for (let px = 0; px < W; px++) {
      const s = (px / (W - 1)) * 2 - 1;
      const as = Math.abs(s);
      const n1 = vnoise(t * 6, s * 6 + 2);
      const n2 = vnoise(t * 40, s * 40);

      const vc = (t - as * 0.55) * 11 + n1 * 0.15;
      const d = Math.abs(vc - Math.round(vc));
      const lateral = (1 - sstep(0, 0.07, d)) * sstep(0.03, 0.12, as) * (1 - sstep(0.7, 1, as));
      const rib = 1 - sstep(0, 0.045, as);

      const light = clamp01(lateral * 0.55 + rib * 0.8);
      const g = [0.12 + 0.05 * n1, 0.27 + 0.1 * n1 + 0.03 * n2, 0.08 + 0.03 * n1];
      const hi = [0.42, 0.6, 0.24];

      const k = (py * W + px) * 4;
      for (let c = 0; c < 3; c++) {
        imgM.data[k + c] = clamp01(mix(g[c], hi[c], light) * (0.9 + 0.2 * n2)) * 255;
      }
      imgM.data[k + 3] = 255;

      const b = clamp01(0.55 - 0.3 * lateral - 0.35 * rib + 0.1 * (n2 - 0.5));
      imgB.data[k] = imgB.data[k + 1] = imgB.data[k + 2] = b * 255;
      imgB.data[k + 3] = 255;
    }
  }
  ctxM.putImageData(imgM, 0, 0);
  ctxB.putImageData(imgB, 0, 0);

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(cBump);
  map.anisotropy = bump.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return { map, bump };
}
