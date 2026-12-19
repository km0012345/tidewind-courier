// Every visible thing, built from primitives: the courier plane, terrain,
// sea, strips, villages, trees, lighthouse, gates and clouds.

import { MeshBuilder } from './geometry.js';
import { heightAt, scatter, RUNWAYS, LIGHTHOUSE, WORLD } from './archipelago.js';
import { clamp, fbm } from './math.js';

const C = {
  crimson: [0.72, 0.16, 0.14], cream: [0.96, 0.90, 0.76], navy: [0.10, 0.20, 0.34],
  glass: [0.45, 0.75, 0.88], dark: [0.16, 0.16, 0.18], tyre: [0.08, 0.08, 0.09],
  brass: [0.85, 0.62, 0.25], white: [0.95, 0.95, 0.93],
};

// The Tidewind courier: high-wing bush plane, local axes +X right, -Z nose.
export function buildAircraft(gearDown, propAngle, flaps) {
  const m = new MeshBuilder();
  // Fuselage, nose to tail.
  m.tube([[-4.6, 0.55], [-4.2, 0.85], [-2.6, 1.0], [-0.4, 1.05, 0.1],
          [1.8, 0.8, 0.25], [3.8, 0.45, 0.45], [5.0, 0.18, 0.6]], 10, C.crimson);
  // Cream cheatline and engine cowling.
  m.tube([[-4.65, 0.57], [-4.2, 0.87], [-3.4, 0.97]], 10, C.navy);
  m.box(0, 0.32, -1.5, 1.5, 0.5, 3.4, C.cream);            // cabin roof band
  m.box(0, 0.62, -1.9, 1.34, 0.62, 1.5, C.glass);          // windshield block
  m.box(0, 0.58, -0.55, 1.42, 0.55, 1.1, C.glass);         // side windows
  // High wing with dihedral tips and cream underside stripes.
  m.box(0, 1.18, -1.1, 7.6, 0.16, 1.9, C.crimson);
  m.box(-4.9, 1.34, -1.1, 2.6, 0.13, 1.7, C.crimson, 0, 0, 0.10);
  m.box(4.9, 1.34, -1.1, 2.6, 0.13, 1.7, C.crimson, 0, 0, -0.10);
  m.box(-5.9, 1.46, -1.1, 0.7, 0.15, 1.72, C.cream, 0, 0, 0.10);
  m.box(5.9, 1.46, -1.1, 0.7, 0.15, 1.72, C.cream, 0, 0, -0.10);
  // Flaps droop with the F key; aileron hints at the tips.
  const droop = flaps * 0.5;
  m.box(-2.2, 1.12 - droop * 0.3, 0.05, 3.4, 0.1, 0.55, C.cream, 0, droop, 0);
  m.box(2.2, 1.12 - droop * 0.3, 0.05, 3.4, 0.1, 0.55, C.cream, 0, droop, 0);
  // Wing struts.
  m.box(-2.0, 0.45, -1.15, 0.12, 1.5, 0.12, C.navy, 0, 0, 0.62);
  m.box(2.0, 0.45, -1.15, 0.12, 1.5, 0.12, C.navy, 0, 0, -0.62);
  // Tail: fin, rudder flash, stabiliser.
  m.box(0, 1.45, 4.55, 0.14, 1.9, 1.5, C.crimson, 0, -0.18, 0);
  m.box(0, 1.9, 4.85, 0.16, 0.8, 0.8, C.cream, 0, -0.18, 0);
  m.box(0, 0.78, 4.6, 3.6, 0.12, 1.1, C.crimson);
  m.box(-1.65, 0.8, 4.6, 0.5, 0.13, 1.12, C.cream);
  m.box(1.65, 0.8, 4.6, 0.5, 0.13, 1.12, C.cream);
  // Propeller: blurred disc plus two blades at the spin angle.
  m.disc(0, 0, -4.78, 1.5, 24, [0.48, 0.45, 0.42]);
  const bx = Math.cos(propAngle), by = Math.sin(propAngle);
  m.box(bx * 0.95, by * 0.95, -4.82, 0.34, 1.9, 0.06, C.dark, 0, 0, propAngle + Math.PI / 2);
  m.box(-bx * 0.95, -by * 0.95, -4.82, 0.34, 1.9, 0.06, C.dark, 0, 0, propAngle + Math.PI / 2);
  m.cone(0, 0, -5.25, 0.34, 0.55, 10, C.brass); // spinner (apex up; reads as a hub)
  m.box(0, 0, -4.95, 0.5, 0.5, 0.4, C.brass);
  // Exhaust stubs and nav lights.
  m.box(-0.75, -0.55, -3.6, 0.16, 0.16, 0.7, C.dark);
  m.box(0.75, -0.55, -3.6, 0.16, 0.16, 0.7, C.dark);
  m.box(-6.25, 1.5, -1.1, 0.22, 0.22, 0.3, [1, 0.15, 0.1]);
  m.box(6.25, 1.5, -1.1, 0.22, 0.22, 0.3, [0.15, 1, 0.3]);
  m.box(0, 2.45, 4.9, 0.18, 0.18, 0.18, [1, 0.95, 0.8]);
  if (gearDown > 0.05) {
    const drop = gearDown;
    for (const sx of [-1, 1]) {
      m.box(sx * 1.15, -0.85 * drop, -1.7, 0.14, 1.5 * drop, 0.14, C.navy, 0, 0, sx * 0.25);
      m.box(sx * 1.45, -1.62 * drop, -1.7, 0.42, 0.78, 0.78, C.tyre);
      m.box(sx * 1.45, -1.62 * drop, -1.7, 0.46, 0.34, 0.34, C.brass);
      m.box(sx * 1.45, -1.25 * drop, -1.7, 0.5, 0.5, 1.15, C.cream); // wheel spat
    }
    m.box(0, -0.8 * drop, -3.9, 0.12, 1.3 * drop, 0.12, C.navy);
    m.box(0, -1.5 * drop, -3.9, 0.34, 0.62, 0.62, C.tyre);
  }
  return m;
}

function terrainColor(h, slope, x, z) {
  const n = fbm(x * 0.004, z * 0.004);
  if (h < 1.2) return [0.85, 0.76, 0.52];                       // wet sand
  if (h < 4) return [0.78, 0.70, 0.45];                         // dry sand
  if (slope > 0.85 || h > 185) return [0.52, 0.50, 0.48];      // rock
  if (h > 150) return [0.62, 0.58, 0.52];
  const g = 0.32 + n * 0.22;
  if (n > 0.72) return [0.55, 0.52, 0.26];                      // dry grass patches
  if (n < 0.3) return [0.13, 0.34, 0.15];                       // deep thickets
  if (h < 26) return [0.30 + n * 0.12, g + 0.14, 0.20];         // meadow
  return [0.16 + n * 0.10, g, 0.16];                            // forest floor
}

export function buildTerrain() {
  const m = new MeshBuilder();
  const N = 150, step = (WORLD * 2) / N;
  const heights = [];
  for (let j = 0; j <= N; j++) {
    heights.push([]);
    for (let i = 0; i <= N; i++)
      heights[j].push(heightAt(-WORLD + i * step, -WORLD + j * step));
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -WORLD + i * step, z = -WORLD + j * step;
    const h00 = heights[j][i], h10 = heights[j][i + 1];
    const h01 = heights[j + 1][i], h11 = heights[j + 1][i + 1];
    const hAvg = (h00 + h10 + h01 + h11) / 4;
    if (hAvg < -4) continue; // deep seabed hides under the sea plane
    const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / step;
    const col = terrainColor(hAvg, slope, x, z);
    m.quad([x, h00, z], [x + step, h10, z], [x + step, h11, z + step], [x, h01, z + step], col);
  }
  return m;
}

export function buildSea() {
  const m = new MeshBuilder();
  const N = 46, step = (WORLD * 4.4) / N, ext = WORLD * 2.2;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -ext + i * step, z = -ext + j * step;
    const n = fbm(x * 0.0011 + 40, z * 0.0011);
    const shallow = clamp(1 + heightAt(x + step / 2, z + step / 2) / 16, 0, 1);
    const col = [
      0.06 + shallow * 0.10 + n * 0.015,
      0.34 + shallow * 0.22 + n * 0.025,
      0.54 + shallow * 0.14,
    ];
    m.quad([x, 0, z], [x + step, 0, z], [x + step, 0, z + step], [x, 0, z + step], col);
  }
  return m;
}

export function buildScenery() {
  const m = new MeshBuilder();
  const { trees, rocks, houses } = scatter();
  for (const t of trees) {
    const s = t.s;
    m.cylinder(t.x, t.h - 1, t.z, 0.5 * s, 4 * s, 5, [0.36, 0.24, 0.14]);
    const g = 0.20 + t.tone * 0.16;
    m.cone(t.x, t.h + 2.6 * s, t.z, 3.4 * s, 8.5 * s, 7, [0.10, g + 0.16, 0.12]);
    m.cone(t.x, t.h + 6.4 * s, t.z, 2.3 * s, 6 * s, 7, [0.13, g + 0.22, 0.14]);
  }
  for (const r of rocks)
    m.box(r.x, r.h + r.s, r.z, 4 * r.s, 3 * r.s, 3.4 * r.s, [0.5, 0.48, 0.46], r.rot, 0.2, 0.15);
  const wallTones = [[0.92,0.85,0.70],[0.88,0.72,0.55],[0.80,0.84,0.86],[0.93,0.78,0.62]];
  const roofTones = [[0.62,0.24,0.16],[0.35,0.30,0.34],[0.55,0.32,0.18],[0.25,0.38,0.42]];
  for (const hs of houses) {
    const wi = Math.floor(hs.tone * 4) % 4;
    m.box(hs.x, hs.h + hs.ht / 2 - 1, hs.z, hs.w, hs.ht, hs.d, wallTones[wi], hs.rot);
    m.box(hs.x, hs.h + hs.ht + 1.6, hs.z, hs.w * 1.12, 3.4, hs.d * 1.12, roofTones[wi], hs.rot, 0, 0.0);
    m.box(hs.x, hs.h + hs.ht * 0.55, hs.z, hs.w * 1.02, hs.ht * 0.32, hs.d * 1.02,
          [0.98, 0.82, 0.45], hs.rot); // lamplit window band
  }
  // Lighthouse on Widow Rock, striped, with a gallery and lamp room.
  const lh = heightAt(LIGHTHOUSE.x, LIGHTHOUSE.z);
  for (let i = 0; i < 5; i++)
    m.cylinder(LIGHTHOUSE.x, lh + i * 9, LIGHTHOUSE.z, 5.2 - i * 0.45, 9, 12,
               i % 2 ? C.crimson : C.white);
  m.cylinder(LIGHTHOUSE.x, lh + 45, LIGHTHOUSE.z, 4.6, 2, 12, C.navy);
  m.cylinder(LIGHTHOUSE.x, lh + 47, LIGHTHOUSE.z, 2.6, 4.5, 10, [1.0, 0.9, 0.55]);
  m.cone(LIGHTHOUSE.x, lh + 51.5, LIGHTHOUSE.z, 3.6, 4, 10, C.navy);
  // Harbour piers and moored boats near Port Sable.
  for (let i = 0; i < 6; i++) {
    const bx = -1330 + i * 46, bz = 560 + (i % 2) * 60;
    m.box(bx, 1.2, bz, 7, 2.4, 22, [0.85, 0.8, 0.72], i * 0.5);
    m.box(bx, 3.4, bz - 3, 5, 3, 7, C.white, i * 0.5);
    m.cylinder(bx, 4, bz + 4, 0.3, 15, 5, [0.4, 0.3, 0.2]);
    m.tri([bx, 18.5, bz + 4], [bx, 5.5, bz + 4], [bx + 6.5, 5.5, bz + 4], [0.96, 0.93, 0.85]);
  }
  return m;
}

export function buildRunways() {
  const m = new MeshBuilder();
  for (const rw of RUNWAYS) {
    const fx = Math.sin(rw.hdg), fz = -Math.cos(rw.hdg);
    const rx = Math.cos(rw.hdg), rz = Math.sin(rw.hdg);
    const y = heightAt(rw.x, rw.z) + 0.35;
    const corner = (a, s) => [rw.x + fx * a + rx * s, y, rw.z + fz * a + rz * s];
    m.quad(corner(-rw.len/2, -rw.wid/2), corner(rw.len/2, -rw.wid/2),
           corner(rw.len/2, rw.wid/2), corner(-rw.len/2, rw.wid/2), [0.23, 0.23, 0.25]);
    // Threshold piano keys, centreline dashes, edge lights.
    for (const end of [-1, 1])
      for (let i = -2; i <= 2; i++) {
        const a = end * (rw.len / 2 - 16), s = i * (rw.wid / 6);
        m.quad(corner(a - 12, s - 1.6), corner(a + 12, s - 1.6),
               corner(a + 12, s + 1.6), corner(a - 12, s + 1.6), C.white);
      }
    for (let a = -rw.len / 2 + 60; a < rw.len / 2 - 40; a += 56)
      m.quad(corner(a, -1.1), corner(a + 30, -1.1), corner(a + 30, 1.1), corner(a, 1.1), [0.95, 0.85, 0.4]);
    for (let a = -rw.len / 2; a <= rw.len / 2; a += 62)
      for (const s of [-rw.wid / 2 - 3, rw.wid / 2 + 3]) {
        const p = corner(a, s);
        m.box(p[0], y + 0.7, p[2], 1.1, 1.4, 1.1, [1.0, 0.82, 0.35]);
      }
    // Windsock and a small hangar beside the strip.
    const wp = corner(-rw.len / 2 + 40, rw.wid / 2 + 26);
    m.cylinder(wp[0], y, wp[2], 0.35, 13, 6, [0.8, 0.8, 0.8]);
    m.cone(wp[0] + 3.4, y + 11.4, wp[2], 1.5, 7, 8, [0.95, 0.45, 0.12]);
    const hp = corner(rw.len / 2 - 90, -rw.wid / 2 - 55);
    m.box(hp[0], y + 7, hp[2], 44, 15, 34, [0.55, 0.60, 0.62], -rw.hdg);
    m.box(hp[0], y + 16.5, hp[2], 47, 4, 37, C.crimson, -rw.hdg);
    m.box(hp[0], y + 6, hp[2], 30, 12, 35, [0.18, 0.20, 0.24], -rw.hdg);
  }
  return m;
}

// One slalom gate mesh, instanced by model matrix per gate.
export function buildGate(color) {
  const m = new MeshBuilder();
  m.ring(0, 0, 0, 26, 2.2, 28, color);
  m.ring(0, 0, 0, 21.5, 0.7, 28, C.white);
  return m;
}
export function buildCrate() {
  const m = new MeshBuilder();
  m.box(0, 0, 0, 2.2, 2.2, 2.2, [0.62, 0.45, 0.26]);
  m.box(0, 0, 0, 2.35, 0.5, 2.35, [0.45, 0.32, 0.18]);
  m.box(0, 1.5, 0, 2.6, 0.25, 2.6, [0.9, 0.35, 0.2]); // parachute canopy hint
  return m;
}
export function buildCloudPuff() {
  const m = new MeshBuilder();
  const puffs = [[0,0,0,1],[0.55,0.08,0.1,0.72],[-0.55,0.05,-0.08,0.66],
                 [0.25,0.22,-0.2,0.55],[-0.2,0.18,0.22,0.5],[0.85,-0.02,-0.15,0.45]];
  for (const [x, y, z, s] of puffs) {
    // Rounded blob: stacked rings of a squashed sphere, sunlit on top.
    const rings = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5, a = t * Math.PI;
      rings.push([Math.cos(a) * 0.34 * s, Math.max(0.02, Math.sin(a)) * 0.62 * s, y + 0]);
    }
    const before = m.pos.length;
    m.tube(rings, 10, [1.0, 0.99, 0.97]);
    // Tube runs along Z; squash it vertically and move it into place.
    for (let i = before; i < m.pos.length; i += 3) {
      m.pos[i] += x;
      m.pos[i + 1] = y + (m.pos[i + 1] - y) * 0.42;
      m.pos[i + 2] += z;
    }
  }
  return m;
}
