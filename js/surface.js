import * as THREE from 'three';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const sstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * A parametric, re-buildable sheet used for petals, sepals and leaves.
 *
 *  u (0..1) runs from the base to the tip along a centre-line that bends
 *  away from the flower's vertical axis by the angle phi(u).
 *  v (-1..1) runs across the width. The cross-section is an arc (cup),
 *  optionally folded (leaf midrib), twisted (pinwheel overlap) and
 *  ruffled along the margin.
 *
 *  The geometry's front face is the INNER (upper) face.
 */
export class Surface {
  constructor(cfg) {
    this.cfg = Object.assign({
      L: 1, W: 1,
      widthFn: (u) => Math.sin(Math.PI * u),
      segsU: 32, segsV: 24,
      angle: 0, r0: 0, h0: 0, seed: 0, fold: 0,
    }, cfg);

    const { segsU, segsV } = this.cfg;
    this.nU = segsU + 1;
    this.nV = segsV + 1;
    const count = this.nU * this.nV;

    this.pos = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const index = [];

    for (let i = 0; i < this.nU; i++) {
      for (let j = 0; j < this.nV; j++) {
        const k = i * this.nV + j;
        uv[k * 2] = j / segsV;
        uv[k * 2 + 1] = i / segsU;
      }
    }
    for (let i = 0; i < segsU; i++) {
      for (let j = 0; j < segsV; j++) {
        const a = i * this.nV + j;
        const b = a + 1;
        const c = a + this.nV;
        const d = c + 1;
        index.push(a, b, c, b, d, c);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geometry.setIndex(index);

    this.cl = {
      r: new Float32Array(this.nU),
      h: new Float32Array(this.nU),
      phi: new Float32Array(this.nU),
    };
  }

  /**
   * d: { phi0, phi1, phiPow, kappa, ruffle, twist, corr, phase }
   */
  update(d) {
    const c = this.cfg;
    const { nU, nV, pos, cl } = this;
    const segsU = c.segsU;
    const segsV = c.segsV;
    const ca = Math.cos(c.angle);
    const sa = Math.sin(c.angle);

    const phiPow = d.phiPow ?? 1.4;
    const kappa = d.kappa ?? 0;
    const ruffle = d.ruffle ?? 0;
    const twist = d.twist ?? 0;
    const corr = d.corr ?? 0;
    const phase = d.phase ?? 0;
    const ct = Math.cos(twist);
    const st = Math.sin(twist);
    const useArc = Math.abs(kappa) > 1e-3;

    // centre-line
    const ds = c.L / segsU;
    let r = c.r0;
    let h = c.h0;
    for (let i = 0; i < nU; i++) {
      const u = i / segsU;
      const phi = d.phi0 + (d.phi1 - d.phi0) * Math.pow(u, phiPow);
      cl.r[i] = r;
      cl.h[i] = h;
      cl.phi[i] = phi;
      r += Math.sin(phi) * ds;
      h += Math.cos(phi) * ds;
    }

    for (let i = 0; i < nU; i++) {
      const u = i / segsU;
      const w = c.W * c.widthFn(u);
      const phi = cl.phi[i];
      const cphi = Math.cos(phi);
      const sphi = Math.sin(phi);
      const cr = cl.r[i];
      const ch = cl.h[i];
      const edgeU = sstep(0.25, 0.65, u);
      const tipU = sstep(0.8, 1.0, u);
      const corrU = sstep(0.15, 0.7, u);

      for (let j = 0; j < nV; j++) {
        const v = -1 + (2 * j) / segsV;
        const av = Math.abs(v);
        const x = v * w;

        let lat;
        let inn;
        if (useArc) {
          lat = Math.sin(kappa * x) / kappa;
          inn = (1 - Math.cos(kappa * x)) / kappa;
        } else {
          lat = x;
          inn = 0;
        }
        inn += c.fold * Math.abs(x);

        let l2 = lat * ct - inn * st;
        let i2 = lat * st + inn * ct;

        const m = Math.max(Math.pow(av, 2.6), tipU) * edgeU;
        if (ruffle > 0) {
          const n =
            0.45 * Math.sin(6.0 * u + 2.3 * v + c.seed + phase) +
            0.3 * Math.sin(11.0 * u - 4.1 * v + c.seed * 1.7 - phase * 1.3) +
            0.15 * Math.sin(19.0 * u + 9.0 * v + c.seed * 2.9 + phase * 0.7) +
            0.1 * Math.sin(31.0 * u - 13.0 * v + c.seed * 3.3 + phase * 1.9);
          i2 += ruffle * m * n;
          l2 += ruffle * 0.45 * m * Math.sin(15.0 * u + 5.0 * v + c.seed) + ruffle * 0.15 * m * Math.sin(29.0 * u - 7.0 * v + c.seed * 2.0);
        }
        if (corr > 0) {
          i2 += corr * (Math.sin(v * 11 + c.seed * 3 + u * 3) + 0.5 * Math.sin(v * 23 + c.seed + u * 7)) * corrU * (1 - 0.5 * m);
        }

        const k = (i * nV + j) * 3;
        pos[k] = ca * cr - sa * l2 - ca * cphi * i2;
        pos[k + 1] = ch + sphi * i2;
        pos[k + 2] = sa * cr + ca * l2 - sa * cphi * i2;
      }
    }

    this.posAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
  }

  /** Read back position + (inner) normal of grid vertex (i, j). */
  sample(i, j, outP, outN) {
    const k = i * this.nV + j;
    outP.set(this.pos[k * 3], this.pos[k * 3 + 1], this.pos[k * 3 + 2]);
    const n = this.geometry.attributes.normal;
    outN.set(n.getX(k), n.getY(k), n.getZ(k));
  }
}
