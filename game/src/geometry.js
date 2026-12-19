// Tiny mesh builder: push coloured, flat-shaded primitives into arrays the
// renderer uploads once. Every shape in the game is built from these.

import { V } from './math.js';

export class MeshBuilder {
  constructor() { this.pos = []; this.col = []; this.nor = []; }
  tri(a, b, c, color) {
    const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(color[0], color[1], color[2]);
      this.nor.push(n[0], n[1], n[2]);
    }
  }
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
  // Axis-aligned box in local space, optionally rotated about Y and pitched.
  box(cx, cy, cz, w, h, d, color, rotY = 0, rotX = 0, rotZ = 0) {
    const x = w / 2, y = h / 2, z = d / 2;
    const corners = [];
    for (const [px, py, pz] of [[-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z],
                                [-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]]) {
      let p = [px, py, pz];
      if (rotZ) { const c = Math.cos(rotZ), s = Math.sin(rotZ); p = [p[0]*c - p[1]*s, p[0]*s + p[1]*c, p[2]]; }
      if (rotX) { const c = Math.cos(rotX), s = Math.sin(rotX); p = [p[0], p[1]*c - p[2]*s, p[1]*s + p[2]*c]; }
      if (rotY) { const c = Math.cos(rotY), s = Math.sin(rotY); p = [p[0]*c + p[2]*s, p[1], -p[0]*s + p[2]*c]; }
      corners.push([p[0] + cx, p[1] + cy, p[2] + cz]);
    }
    const faces = [[0,1,2,3],[5,4,7,6],[4,0,3,7],[1,5,6,2],[3,2,6,7],[4,5,1,0]];
    const shade = [0.82, 0.9, 0.72, 0.78, 1.0, 0.55];
    faces.forEach((f, i) => {
      const c = color.map(v => v * shade[i]);
      this.quad(corners[f[0]], corners[f[1]], corners[f[2]], corners[f[3]], c);
    });
  }
  // Tapered tube along Z (fuselage, lighthouse): rings of [z, radius, yOff].
  tube(rings, sides, color, capEnd = true) {
    const ringPts = rings.map(([z, r, yo = 0]) => {
      const pts = [];
      for (let i = 0; i < sides; i++) {
        const a = i / sides * Math.PI * 2;
        pts.push([Math.cos(a) * r, Math.sin(a) * r + yo, z]);
      }
      return pts;
    });
    for (let r = 0; r < ringPts.length - 1; r++) {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const shade = 0.78 + 0.22 * Math.sin(i / sides * Math.PI * 2);
        this.quad(ringPts[r][i], ringPts[r][j], ringPts[r + 1][j], ringPts[r + 1][i],
                  color.map(v => v * shade));
      }
    }
    if (capEnd) {
      const last = ringPts[ringPts.length - 1];
      const c = [0, rings[rings.length - 1][2] || 0, rings[rings.length - 1][0]];
      for (let i = 0; i < sides; i++) this.tri(c, last[(i + 1) % sides], last[i], color);
    }
  }
  cone(cx, cy, cz, r, h, sides, color) {
    const apex = [cx, cy + h, cz];
    for (let i = 0; i < sides; i++) {
      const a1 = i / sides * Math.PI * 2, a2 = (i + 1) / sides * Math.PI * 2;
      const shade = 0.75 + 0.25 * Math.cos(a1 - 0.7);
      this.tri([cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r],
               [cx + Math.cos(a2) * r, cy, cz + Math.sin(a2) * r],
               apex, color.map(v => v * shade));
    }
  }
  cylinder(cx, cy, cz, r, h, sides, color) {
    for (let i = 0; i < sides; i++) {
      const a1 = i / sides * Math.PI * 2, a2 = (i + 1) / sides * Math.PI * 2;
      const shade = 0.72 + 0.28 * Math.cos(a1 - 0.7);
      this.quad([cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r],
                [cx + Math.cos(a2) * r, cy, cz + Math.sin(a2) * r],
                [cx + Math.cos(a2) * r, cy + h, cz + Math.sin(a2) * r],
                [cx + Math.cos(a1) * r, cy + h, cz + Math.sin(a1) * r],
                color.map(v => v * shade));
    }
  }
  // Flat disc facing -Z (propeller blur, wheels seen head-on).
  disc(cx, cy, cz, r, sides, color) {
    for (let i = 0; i < sides; i++) {
      const a1 = i / sides * Math.PI * 2, a2 = (i + 1) / sides * Math.PI * 2;
      this.tri([cx, cy, cz],
               [cx + Math.cos(a2) * r, cy + Math.sin(a2) * r, cz],
               [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, cz], color);
    }
  }
  // Ring (torus) in the XY plane, tube radius tr — the slalom gates.
  ring(cx, cy, cz, r, tr, segs, color, rotY = 0) {
    const pt = (a, b) => {
      const rr = r + Math.cos(b) * tr;
      let p = [Math.cos(a) * rr, Math.sin(a) * rr, Math.sin(b) * tr];
      if (rotY) { const c = Math.cos(rotY), s = Math.sin(rotY); p = [p[0]*c + p[2]*s, p[1], -p[0]*s + p[2]*c]; }
      return [p[0] + cx, p[1] + cy, p[2] + cz];
    };
    for (let i = 0; i < segs; i++) {
      const a1 = i / segs * Math.PI * 2, a2 = (i + 1) / segs * Math.PI * 2;
      for (let j = 0; j < 6; j++) {
        const b1 = j / 6 * Math.PI * 2, b2 = (j + 1) / 6 * Math.PI * 2;
        const shade = 0.8 + 0.2 * Math.sin(a1);
        this.quad(pt(a1, b1), pt(a2, b1), pt(a2, b2), pt(a1, b2), color.map(v => v * shade));
      }
    }
  }
  get count() { return this.pos.length / 3; }
}
