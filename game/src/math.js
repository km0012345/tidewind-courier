// Small vector / matrix helpers shared by the renderer and the flight model.
// Matrices are column-major, the layout WebGL uniformMatrix4fv expects.

export const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const deg = r => r * 180 / Math.PI;
export const rad = d => d * Math.PI / 180;
export const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));

// Deterministic hash noise so the archipelago is the same for every pilot.
export function hash2(x, z) {
  let n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
export function smoothNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(
    lerp(hash2(xi, zi), hash2(xi + 1, zi), u),
    lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v);
}
export function fbm(x, z) {
  return smoothNoise(x, z) * 0.55 + smoothNoise(x * 2.13, z * 2.13) * 0.3
       + smoothNoise(x * 4.7, z * 4.7) * 0.15;
}

export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm(a) { const l = V.len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
};

// Heading 0 = north (-Z), positive heading turns toward east (+X).
export function forwardVec(heading, pitch) {
  const cp = Math.cos(pitch);
  return [Math.sin(heading) * cp, Math.sin(pitch), -Math.cos(heading) * cp];
}
export function rightVec(heading, roll) {
  const c = Math.cos(roll), s = Math.sin(roll);
  return [Math.cos(heading) * c, -s, Math.sin(heading) * c];
}
export function upVec(heading, pitch, roll) {
  return V.norm(V.cross(rightVec(heading, roll), forwardVec(heading, pitch)));
}

export function matIdentity() {
  return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
}
export function matMul(a, b) { // a * b
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
export function matPerspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0]);
}
// View matrix looking from eye along dir with the given up.
export function matLook(eye, dir, up) {
  const z = V.norm(V.scale(dir, -1));
  const x = V.norm(V.cross(up, z));
  const y = V.cross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -V.dot(x, eye), -V.dot(y, eye), -V.dot(z, eye), 1]);
}
// Model matrix: translate, then yaw (heading), pitch, roll. Aircraft local
// axes: +X right wing, +Y up, -Z nose (so it matches forwardVec at rest).
export function matModel(pos, heading, pitch, roll, scale = 1) {
  const f = forwardVec(heading, pitch);
  const rh = [Math.cos(heading), 0, Math.sin(heading)]; // level right wing
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r = V.add(V.scale(rh, cr), V.scale(V.cross(f, rh), sr));
  const u = V.cross(r, f);
  const b = V.scale(f, -1); // local +Z points at the tail
  return new Float32Array([
    r[0] * scale, r[1] * scale, r[2] * scale, 0,
    u[0] * scale, u[1] * scale, u[2] * scale, 0,
    b[0] * scale, b[1] * scale, b[2] * scale, 0,
    pos[0], pos[1], pos[2], 1]);
}
export function matTranslateScale(pos, s) {
  return new Float32Array([s,0,0,0, 0,s,0,0, 0,0,s,0, pos[0],pos[1],pos[2],1]);
}
