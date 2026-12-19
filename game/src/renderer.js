// Raw WebGL renderer: one lambert+fog shader for every mesh, a gradient sky
// dome, sun disc, and a point-sprite pass for smoke, spray and sparks.

import { matIdentity, matLook, matMul, matPerspective, V } from './math.js';

const VERT = `
attribute vec3 aPos; attribute vec3 aCol; attribute vec3 aNor;
uniform mat4 uMVP; uniform mat4 uModel;
varying vec3 vCol; varying vec3 vNor; varying float vDist;
void main(){
  vec4 world = uModel * vec4(aPos, 1.0);
  vCol = aCol;
  vNor = normalize(mat3(uModel) * aNor);
  vec4 clip = uMVP * vec4(aPos, 1.0);
  vDist = clip.w;
  gl_Position = clip;
}`;
const FRAG = `
precision mediump float;
varying vec3 vCol; varying vec3 vNor; varying float vDist;
uniform vec3 uSun; uniform vec3 uFog; uniform float uAlpha; uniform float uFlat;
void main(){
  float diff = max(dot(normalize(vNor), uSun), 0.0);
  vec3 lit = vCol * mix(0.42 + 0.72 * diff, 1.0, uFlat);
  float fog = 1.0 - exp(-vDist * 0.00021);
  gl_FragColor = vec4(mix(lit, uFog, clamp(fog, 0.0, 0.92)), uAlpha);
}`;
const SKY_VERT = `
attribute vec3 aPos; varying vec3 vDir; uniform mat4 uMVP;
void main(){ vDir = aPos; vec4 p = uMVP * vec4(aPos, 1.0); gl_Position = p.xyww; }`;
const SKY_FRAG = `
precision mediump float; varying vec3 vDir;
uniform vec3 uSun; uniform vec3 uHorizon; uniform vec3 uZenith;
void main(){
  vec3 d = normalize(vDir);
  float t = pow(clamp(d.y, 0.0, 1.0), 0.55);
  vec3 col = mix(uHorizon, uZenith, t);
  float sunAmt = pow(max(dot(d, uSun), 0.0), 340.0);
  float glow = pow(max(dot(d, uSun), 0.0), 7.0);
  col += vec3(1.0, 0.82, 0.5) * sunAmt * 1.6 + vec3(1.0, 0.62, 0.32) * glow * 0.30;
  gl_FragColor = vec4(col, 1.0);
}`;
const PT_VERT = `
attribute vec3 aPos; attribute vec4 aCol; attribute float aSize;
uniform mat4 uVP; varying vec4 vCol;
void main(){
  vCol = aCol;
  vec4 p = uVP * vec4(aPos, 1.0);
  gl_PointSize = clamp(aSize * 900.0 / max(p.w, 1.0), 1.0, 90.0);
  gl_Position = p;
}`;
const PT_FRAG = `
precision mediump float; varying vec4 vCol;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.08, length(d)) * vCol.a;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol.rgb, a);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src); gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  const uni = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    uni[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, uni };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    this.meshProg = program(gl, VERT, FRAG);
    this.skyProg = program(gl, SKY_VERT, SKY_FRAG);
    this.ptProg = program(gl, PT_VERT, PT_FRAG);
    this.sun = V.norm([-0.55, 0.62, -0.45]);
    this.fog = [0.78, 0.85, 0.90];
    this.horizon = [0.98, 0.80, 0.58];
    this.zenith = [0.20, 0.46, 0.74];
    // Sky dome: a big inverted cube is plenty with the gradient shader.
    const s = 1, cube = [];
    const faces = [[-s,-s,-s],[s,-s,-s],[s,s,-s],[-s,s,-s],[s,-s,s],[-s,-s,s],[-s,s,s],[s,s,s]];
    const idx = [0,1,2,0,2,3, 4,5,6,4,6,7, 5,0,3,5,3,6, 1,4,7,1,7,2, 3,2,7,3,7,6, 5,4,1,5,1,0];
    for (const i of idx) cube.push(...faces[i]);
    this.skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cube), gl.STATIC_DRAW);
    this.ptBuf = gl.createBuffer();
    this.resize();
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.aspect = w / h;
    this.gl.viewport(0, 0, w, h);
  }
  upload(builder) {
    const gl = this.gl;
    const mk = arr => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      return b;
    };
    return { pos: mk(builder.pos), col: mk(builder.col), nor: mk(builder.nor), count: builder.count };
  }
  free(mesh) {
    const gl = this.gl;
    gl.deleteBuffer(mesh.pos); gl.deleteBuffer(mesh.col); gl.deleteBuffer(mesh.nor);
  }
  begin(eye, dir, up, fovy = 1.12) {
    this.resize();
    const gl = this.gl;
    this.proj = matPerspective(fovy, this.aspect, 0.4, 14000);
    this.view = matLook(eye, dir, up);
    this.vp = matMul(this.proj, this.view);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.clearColor(this.fog[0], this.fog[1], this.fog[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // Sky first, depth write off; the dome follows the camera by using a
    // rotation-only view (translation stripped).
    const rotOnly = new Float32Array(this.view);
    rotOnly[12] = rotOnly[13] = rotOnly[14] = 0;
    gl.useProgram(this.skyProg.p);
    gl.depthMask(false);
    gl.uniformMatrix4fv(this.skyProg.uni.uMVP, false, matMul(this.proj, rotOnly));
    gl.uniform3fv(this.skyProg.uni.uSun, this.sun);
    gl.uniform3fv(this.skyProg.uni.uHorizon, this.horizon);
    gl.uniform3fv(this.skyProg.uni.uZenith, this.zenith);
    const loc = gl.getAttribLocation(this.skyProg.p, 'aPos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
    gl.disableVertexAttribArray(loc);
    gl.depthMask(true);
    gl.useProgram(this.meshProg.p);
    gl.uniform3fv(this.meshProg.uni.uSun, this.sun);
    gl.uniform3fv(this.meshProg.uni.uFog, this.fog);
    gl.uniform1f(this.meshProg.uni.uAlpha, 1);
    gl.uniform1f(this.meshProg.uni.uFlat, 0);
  }
  draw(mesh, model = matIdentity(), alpha = 1, flat = 0) {
    const gl = this.gl, prog = this.meshProg;
    gl.useProgram(prog.p);
    if (alpha < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
    gl.uniformMatrix4fv(prog.uni.uMVP, false, matMul(this.vp, model));
    gl.uniformMatrix4fv(prog.uni.uModel, false, model);
    gl.uniform1f(prog.uni.uAlpha, alpha);
    gl.uniform1f(prog.uni.uFlat, flat);
    const bind = (name, buf) => {
      const loc = gl.getAttribLocation(prog.p, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
      return loc;
    };
    const locs = [bind('aPos', mesh.pos), bind('aCol', mesh.col), bind('aNor', mesh.nor)];
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    for (const l of locs) gl.disableVertexAttribArray(l);
    if (alpha < 1) { gl.disable(gl.BLEND); gl.depthMask(true); }
  }
  // particles: flat array of [x,y,z, r,g,b,a, size]
  drawParticles(data, count) {
    if (!count) return;
    const gl = this.gl, prog = this.ptProg;
    gl.useProgram(prog.p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.uniformMatrix4fv(prog.uni.uVP, false, this.vp);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ptBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 8), gl.DYNAMIC_DRAW);
    const stride = 8 * 4;
    const bind = (name, size, off) => {
      const loc = gl.getAttribLocation(prog.p, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
      return loc;
    };
    const locs = [bind('aPos', 3, 0), bind('aCol', 4, 12), bind('aSize', 1, 28)];
    gl.drawArrays(gl.POINTS, 0, count);
    for (const l of locs) gl.disableVertexAttribArray(l);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }
}
