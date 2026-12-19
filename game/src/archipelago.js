// The Tidewind archipelago: five islands, three strips, one lighthouse.
// Height is a pure function of (x, z) so physics, rendering and the minimap
// all agree about where the ground is.

import { clamp, fbm, hash2 } from './math.js';

export const WORLD = 4600; // half-extent of the flyable square, metres

const ISLANDS = [
  { x: -1500, z: 900,  r: 1250, h: 150, name: 'Home Isle' },
  { x: 1350,  z: 1250, r: 950,  h: 210, name: 'Kestrel Peak' },
  { x: 300,   z: -1500, r: 1150, h: 120, name: 'Palm Shoal' },
  { x: -2100, z: -1300, r: 780, h: 260, name: 'Widow Rock' },
  { x: 2250,  z: -750, r: 700,  h: 95,  name: 'Tern Cay' },
  { x: -250,  z: 150,  r: 520,  h: 55,  name: 'Gull Bar' },
];

// Runways: centre, heading (rad, 0 = north), length, width, surface name.
export const RUNWAYS = [
  { x: -1500, z: 1150, hdg: 0,        len: 620, wid: 34, name: 'Home Strip',   home: true },
  { x: 300,   z: -1180, hdg: Math.PI / 2.4, len: 520, wid: 30, name: 'Palm Shoal Strip' },
  { x: 2250,  z: -700, hdg: -Math.PI / 3,   len: 440, wid: 28, name: 'Tern Cay Strip' },
  { x: 1250,  z: 1500, hdg: Math.PI / 5,    len: 480, wid: 30, name: 'Kestrel Strip' },
];

export const LIGHTHOUSE = { x: -2050, z: -1150 };
export const VILLAGES = [
  { x: -1180, z: 760, name: 'Port Sable', n: 26 },
  { x: 560, z: -1420, name: 'Palm Shoal Town', n: 20 },
  { x: 2320, z: -560, name: 'Tern Cay Village', n: 14 },
  { x: 1420, z: 1080, name: 'Kestrel Hamlet', n: 16 },
];

function rawHeight(x, z) {
  let h = -26; // seabed
  for (const isle of ISLANDS) {
    const d = Math.hypot(x - isle.x, z - isle.z) / isle.r;
    if (d < 1.6) {
      const dome = Math.max(0, 1 - d * d);
      h += isle.h * dome * dome * (0.72 + 0.55 * fbm(x * 0.0016 + isle.x, z * 0.0016));
    }
  }
  h += (fbm(x * 0.0009, z * 0.0009) - 0.5) * 14;
  return h;
}

// Distance from a point to a runway centreline segment, and along-track t.
export function runwayFrame(rw, x, z) {
  const fx = Math.sin(rw.hdg), fz = -Math.cos(rw.hdg);
  const dx = x - rw.x, dz = z - rw.z;
  const along = dx * fx + dz * fz;
  const side = dx * Math.cos(rw.hdg) + dz * Math.sin(rw.hdg);
  return { along, side };
}

const runwayBase = RUNWAYS.map(rw => Math.max(6, rawHeight(rw.x, rw.z)));

export function heightAt(x, z) {
  let h = rawHeight(x, z);
  // Flatten a generous apron around each strip so approaches are fair.
  for (let i = 0; i < RUNWAYS.length; i++) {
    const rw = RUNWAYS[i];
    const { along, side } = runwayFrame(rw, x, z);
    const da = Math.max(0, Math.abs(along) - rw.len / 2);
    const ds = Math.max(0, Math.abs(side) - rw.wid / 2);
    const d = Math.hypot(da, ds);
    if (d < 260) {
      const t = clamp(d / 260, 0, 1);
      const s = t * t * (3 - 2 * t);
      h = runwayBase[i] * (1 - s) + h * s;
    }
  }
  return h;
}
export function runwayHeight(i) { return runwayBase[i]; }
export function onRunway(x, z) {
  for (let i = 0; i < RUNWAYS.length; i++) {
    const rw = RUNWAYS[i];
    const { along, side } = runwayFrame(rw, x, z);
    if (Math.abs(along) <= rw.len / 2 && Math.abs(side) <= rw.wid / 2) return i;
  }
  return -1;
}
export function nearestRunway(x, z) {
  let best = 0, bd = 1e18;
  RUNWAYS.forEach((rw, i) => {
    const d = Math.hypot(x - rw.x, z - rw.z);
    if (d < bd) { bd = d; best = i; }
  });
  return { index: best, dist: bd, runway: RUNWAYS[best] };
}
export function surfaceAt(x, z) {
  if (onRunway(x, z) >= 0) return 'runway';
  const h = heightAt(x, z);
  if (h <= 0.4) return 'water';
  if (h < 3) return 'sand';
  // Slope check for rock.
  const s = Math.abs(heightAt(x + 14, z) - h) + Math.abs(heightAt(x, z + 14) - h);
  return s > 16 ? 'rock' : 'grass';
}

// Deterministic scatter: trees, rocks, houses. Same seed, same islands.
export function scatter() {
  const trees = [], rocks = [], houses = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 5200; i++) {
    const x = (rnd() * 2 - 1) * WORLD, z = (rnd() * 2 - 1) * WORLD;
    const h = heightAt(x, z);
    if (h > 4 && h < 130 && onRunway(x, z) < 0) {
      const slope = Math.abs(heightAt(x + 12, z) - h);
      if (slope < 9 && rnd() < 0.82) trees.push({ x, z, h, s: 0.8 + rnd() * 1.5, tone: rnd() });
      else if (rnd() < 0.4) rocks.push({ x, z, h, s: 0.7 + rnd() * 2.2, rot: rnd() * 6.28 });
    }
  }
  for (const v of VILLAGES) {
    for (let i = 0; i < v.n; i++) {
      const a = rnd() * Math.PI * 2, r = 30 + rnd() * 190;
      const x = v.x + Math.cos(a) * r, z = v.z + Math.sin(a) * r;
      const h = heightAt(x, z);
      if (h > 2 && onRunway(x, z) < 0)
        houses.push({ x, z, h, w: 14 + rnd() * 16, d: 12 + rnd() * 14,
                      ht: 8 + rnd() * 13, rot: Math.floor(rnd() * 4) * Math.PI / 2 + rnd() * 0.3,
                      tone: rnd() });
    }
  }
  return { trees, rocks, houses };
}

export function cloudField() {
  const clouds = [];
  for (let i = 0; i < 90; i++) {
    const x = (hash2(i, 3) * 2 - 1) * WORLD * 1.15;
    const z = (hash2(i, 9) * 2 - 1) * WORLD * 1.15;
    clouds.push({ x, z, y: 430 + hash2(i, 5) * 260, s: 130 + hash2(i, 7) * 260, drift: 1.5 + hash2(i, 11) * 2 });
  }
  return clouds;
}
