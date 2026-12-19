// 2D overlay: flight instruments, compass tape, minimap, warnings and the
// cockpit panel. Drawn every frame over the WebGL scene.

import { clamp, deg, wrapPi } from './math.js';
import { heightAt, RUNWAYS, WORLD } from './archipelago.js';

const INK = '#ffe9b8', DIM = 'rgba(210,230,240,0.85)', WARN = '#ff5a4a', OK = '#8fe388';

export class Hud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mapCache = null;
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.w = w; this.h = h; this.dpr = dpr;
  }
  // state: {plane, mission, objective:{label,dist,screen}, message, camera,
  //         wind, time, score, paused, help}
  draw(s) {
    this.resize();
    const c = this.ctx, W = this.w, H = this.h, u = this.dpr;
    c.clearRect(0, 0, W, H);
    if (!s.plane) return;
    const p = s.plane;
    this.compass(c, W, u, p.heading);
    this.tape(c, 26 * u, H / 2, u, p.speed * 1.944, 'KT', 20);
    this.tape(c, W - 92 * u, H / 2, u, p.pos[1] * 3.281, 'FT', 200);
    this.attitude(c, W / 2, H - 118 * u, 54 * u, p);
    this.gauges(c, W, H, u, p, s);
    this.minimap(c, W - 196 * u, 64 * u, 168 * u, p, s.objective);
    this.objective(c, W, H, u, s);
    if (s.camera === 'cockpit') this.cockpit(c, W, H, u, p);
    if (p.stalled && !p.onGround) this.banner(c, W, H, u, 'STALL — NOSE DOWN, POWER UP', WARN);
    else if (p.fuel < 14 && !p.onGround) this.banner(c, W, H, u, 'LOW FUEL', '#ffb04a');
    else if (!p.onGround && p.gear < 0.5 && p.pos[1] - heightAt(p.pos[0], p.pos[2]) < 60
             && p.sinkRate < -1) this.banner(c, W, H, u, 'GEAR UP!', '#ffb04a');
    if (s.message) {
      c.font = `bold ${21 * u}px Georgia, serif`;
      c.textAlign = 'center';
      c.fillStyle = 'rgba(0,0,0,0.45)';
      const wdt = c.measureText(s.message).width + 36 * u;
      c.beginPath(); c.roundRect(W / 2 - wdt / 2, 64 * u, wdt, 38 * u, 9 * u); c.fill();
      c.fillStyle = INK;
      c.fillText(s.message, W / 2, 90 * u);
    }
    if (s.paused) this.banner(c, W, H, u, 'PAUSED — P to resume', INK, 0.5);
    if (s.help) this.helpCard(c, W, H, u);
  }
  banner(c, W, H, u, text, color, at = 0.24) {
    c.font = `bold ${26 * u}px Georgia, serif`;
    c.textAlign = 'center';
    c.fillStyle = 'rgba(20,0,0,0.4)';
    const wdt = c.measureText(text).width + 44 * u;
    c.beginPath(); c.roundRect(W / 2 - wdt / 2, H * at - 34 * u, wdt, 48 * u, 10 * u); c.fill();
    c.fillStyle = color;
    c.fillText(text, W / 2, H * at);
  }
  compass(c, W, u, heading) {
    const cx = W / 2, w = 420 * u, y = 18 * u;
    c.fillStyle = 'rgba(6,24,38,0.55)';
    c.beginPath(); c.roundRect(cx - w / 2, y, w, 34 * u, 8 * u); c.fill();
    c.strokeStyle = 'rgba(255,217,138,0.5)'; c.stroke();
    const hdgDeg = ((deg(heading) % 360) + 360) % 360;
    c.textAlign = 'center';
    for (let d = -60; d <= 60; d += 15) {
      const val = ((Math.round(hdgDeg / 15) * 15 + d) % 360 + 360) % 360;
      const x = cx + (d - (hdgDeg % 15)) * (w / 130);
      const label = val === 0 ? 'N' : val === 90 ? 'E' : val === 180 ? 'S' : val === 270 ? 'W'
        : String(val).padStart(3, '0');
      c.fillStyle = val % 90 === 0 ? '#ffd98a' : DIM;
      c.font = `bold ${14 * u}px ui-monospace, monospace`;
      c.fillText(label, x, y + 22 * u);
    }
    c.fillStyle = WARN;
    c.beginPath();
    c.moveTo(cx - 7 * u, y + 34 * u); c.lineTo(cx + 7 * u, y + 34 * u); c.lineTo(cx, y + 25 * u);
    c.fill();
    c.fillStyle = INK;
    c.font = `bold ${15 * u}px ui-monospace, monospace`;
    c.fillText(String(Math.round(hdgDeg)).padStart(3, '0') + '°', cx, y + 52 * u);
  }
  tape(c, x, cy, u, value, unit, step) {
    const h = 300 * u, w = 66 * u;
    c.fillStyle = 'rgba(6,24,38,0.55)';
    c.beginPath(); c.roundRect(x, cy - h / 2, w, h, 8 * u); c.fill();
    c.strokeStyle = 'rgba(255,217,138,0.45)'; c.stroke();
    c.save();
    c.beginPath(); c.rect(x, cy - h / 2, w, h); c.clip();
    c.textAlign = 'center';
    const base = Math.round(value / step) * step;
    for (let d = -4; d <= 4; d++) {
      const v = base + d * step;
      if (v < 0) continue;
      const y = cy - (v - value) / step * 38 * u;
      c.fillStyle = DIM;
      c.font = `${13 * u}px ui-monospace, monospace`;
      c.fillText(String(Math.round(v)), x + w / 2, y + 4 * u);
      c.fillRect(x + 4 * u, y, 9 * u, 1.6 * u);
      c.fillRect(x + w - 13 * u, y, 9 * u, 1.6 * u);
    }
    c.restore();
    c.fillStyle = 'rgba(120,30,20,0.85)';
    c.beginPath(); c.roundRect(x - 4 * u, cy - 15 * u, w + 8 * u, 30 * u, 6 * u); c.fill();
    c.fillStyle = '#fff';
    c.font = `bold ${16 * u}px ui-monospace, monospace`;
    c.fillText(String(Math.round(value)), x + w / 2, cy + 6 * u);
    c.fillStyle = INK;
    c.font = `bold ${12 * u}px Georgia, serif`;
    c.fillText(unit, x + w / 2, cy - h / 2 - 8 * u);
  }
  attitude(c, cx, cy, r, p) {
    c.save();
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip();
    c.translate(cx, cy);
    c.rotate(-p.roll);
    const pitchPx = clamp(deg(p.pitch), -40, 40) * r / 45;
    c.fillStyle = '#3d7ab5'; c.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
    c.fillStyle = '#7a5a34'; c.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
    c.fillStyle = '#fff'; c.fillRect(-r * 1.6, pitchPx - 1.5, r * 3.2, 3);
    c.fillStyle = 'rgba(255,255,255,0.75)';
    for (const d of [-20, -10, 10, 20]) {
      const y = pitchPx - d * r / 45;
      c.fillRect(-r * 0.32, y - 1, r * 0.64, 2);
    }
    c.restore();
    c.strokeStyle = '#c9a45c'; c.lineWidth = 3;
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = '#ffd98a'; c.lineWidth = 4;
    c.beginPath();
    c.moveTo(cx - r * 0.62, cy); c.lineTo(cx - r * 0.2, cy); c.lineTo(cx - r * 0.2, cy + r * 0.16);
    c.moveTo(cx + r * 0.62, cy); c.lineTo(cx + r * 0.2, cy); c.lineTo(cx + r * 0.2, cy + r * 0.16);
    c.stroke();
    c.fillStyle = '#ffd98a';
    c.beginPath(); c.arc(cx, cy, 3.5, 0, Math.PI * 2); c.fill();
  }
  gauges(c, W, H, u, p, s) {
    const x = 26 * u, y = H - 168 * u;
    c.fillStyle = 'rgba(6,24,38,0.55)';
    c.beginPath(); c.roundRect(x, y, 218 * u, 142 * u, 9 * u); c.fill();
    c.strokeStyle = 'rgba(255,217,138,0.45)'; c.stroke();
    const bar = (label, frac, color, text, row) => {
      const by = y + (18 + row * 30) * u;
      c.fillStyle = DIM; c.textAlign = 'left';
      c.font = `bold ${12 * u}px Georgia, serif`;
      c.fillText(label, x + 12 * u, by + 4 * u);
      c.fillStyle = 'rgba(255,255,255,0.16)';
      c.beginPath(); c.roundRect(x + 74 * u, by - 7 * u, 84 * u, 13 * u, 4 * u); c.fill();
      c.fillStyle = color;
      c.beginPath(); c.roundRect(x + 74 * u, by - 7 * u, 84 * u * clamp(frac, 0, 1), 13 * u, 4 * u); c.fill();
      c.fillStyle = INK;
      c.font = `${12 * u}px ui-monospace, monospace`;
      c.fillText(text, x + 164 * u, by + 4 * u);
    };
    bar('THR', p.throttle, '#ffb04a', Math.round(p.throttle * 100) + '%', 0);
    bar('FUEL', p.fuel / p.fuelMax, p.fuel < 14 ? WARN : OK, Math.round(p.fuel), 1);
    bar('HULL', p.hull / 100, p.hull < 35 ? WARN : '#7ec8e8', Math.round(p.hull) + '%', 2);
    c.fillStyle = DIM;
    c.font = `${12.5 * u}px ui-monospace, monospace`;
    const vs = Math.round(p.sinkRate * 196.85);
    c.fillText(`VS ${vs >= 0 ? '+' : ''}${vs} fpm`, x + 12 * u, y + 112 * u);
    c.fillText(`AGL ${Math.max(0, Math.round((p.pos[1] - heightAt(p.pos[0], p.pos[2])) * 3.281))} ft`,
               x + 118 * u, y + 112 * u);
    const gearTxt = p.gear > 0.95 ? 'GEAR ▼' : p.gear < 0.05 ? 'GEAR ▲' : 'GEAR …';
    c.fillStyle = p.gear > 0.95 ? OK : '#ffb04a';
    c.fillText(gearTxt, x + 12 * u, y + 134 * u);
    c.fillStyle = p.flaps ? OK : DIM;
    c.fillText('FLAP ' + (p.flaps === 0 ? 'UP' : p.flaps < 1 ? '1' : 'FULL'), x + 82 * u, y + 134 * u);
    if (s.windText) { c.fillStyle = DIM; c.fillText(s.windText, x + 152 * u, y + 134 * u); }
  }
  minimap(c, x, y, size, p, objective) {
    if (!this.mapCache) {
      const off = document.createElement('canvas');
      off.width = off.height = 168;
      const oc = off.getContext('2d');
      for (let j = 0; j < 84; j++) for (let i = 0; i < 84; i++) {
        const wx = (i / 84 * 2 - 1) * 3400, wz = (j / 84 * 2 - 1) * 3400;
        const h = heightAt(wx, wz);
        oc.fillStyle = h <= 0 ? '#1d5a7a' : h < 4 ? '#c9b578' : h < 60 ? '#4a7d3c'
          : h < 140 ? '#6b7a4a' : '#9a948a';
        oc.fillRect(i * 2, j * 2, 2, 2);
      }
      this.mapCache = off;
    }
    c.save();
    c.beginPath(); c.roundRect(x, y, size, size, 10); c.clip();
    c.drawImage(this.mapCache, x, y, size, size);
    const toMap = (wx, wz) => [x + (wx / 3400 * 0.5 + 0.5) * size,
                               y + (wz / 3400 * 0.5 + 0.5) * size];
    c.fillStyle = '#fff';
    for (const rw of RUNWAYS) {
      const [mx, my] = toMap(rw.x, rw.z);
      c.save(); c.translate(mx, my); c.rotate(rw.hdg);
      c.fillRect(-1.6, -8, 3.2, 16); c.restore();
    }
    if (objective && objective.pos) {
      const [ox, oy] = toMap(objective.pos[0], objective.pos[2]);
      c.strokeStyle = '#ffd98a'; c.lineWidth = 2.4;
      c.beginPath(); c.arc(ox, oy, 7, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#ffd98a';
      c.beginPath(); c.arc(ox, oy, 2.6, 0, Math.PI * 2); c.fill();
    }
    const [px, py] = toMap(p.pos[0], p.pos[2]);
    c.save(); c.translate(px, py); c.rotate(p.heading);
    c.fillStyle = '#ffdf6b';
    c.beginPath();
    c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 3.6); c.lineTo(-6, 7);
    c.closePath(); c.fill();
    c.restore();
    c.restore();
    c.strokeStyle = 'rgba(255,217,138,0.55)'; c.lineWidth = 1.6;
    c.beginPath(); c.roundRect(x, y, size, size, 10); c.stroke();
    c.fillStyle = INK; c.textAlign = 'left';
    c.font = `bold ${12 * this.dpr}px Georgia, serif`;
    c.fillText('N ↑', x + 8 * this.dpr, y + 16 * this.dpr);
  }
  objective(c, W, H, u, s) {
    const o = s.objective;
    c.textAlign = 'left';
    c.fillStyle = 'rgba(6,24,38,0.55)';
    c.beginPath(); c.roundRect(26 * u, 64 * u, 330 * u, 74 * u, 9 * u); c.fill();
    c.strokeStyle = 'rgba(255,217,138,0.45)'; c.stroke();
    c.fillStyle = '#ffd98a';
    c.font = `bold ${15 * u}px Georgia, serif`;
    c.fillText(s.missionName || 'Free Flight', 40 * u, 88 * u);
    c.fillStyle = DIM;
    c.font = `${13.5 * u}px Georgia, serif`;
    c.fillText(o ? o.label : '', 40 * u, 110 * u);
    c.fillStyle = INK;
    c.font = `${13 * u}px ui-monospace, monospace`;
    const mins = Math.floor(s.time / 60), secs = Math.floor(s.time % 60);
    c.fillText(`${mins}:${String(secs).padStart(2, '0')}   SCORE ${s.score}`, 40 * u, 130 * u);
    if (o && o.screen && s.avionics) {
      const [sx, sy, behind] = o.screen;
      if (!behind) {
        c.save();
        c.translate(sx, sy);
        c.rotate(Math.PI / 4);
        c.strokeStyle = '#ffd98a'; c.lineWidth = 2.6;
        c.strokeRect(-11 * u, -11 * u, 22 * u, 22 * u);
        c.restore();
        c.fillStyle = INK; c.textAlign = 'center';
        c.font = `bold ${13 * u}px ui-monospace, monospace`;
        c.fillText(o.distText, sx, sy + 30 * u);
      }
    }
    if (o && o.bearing !== undefined) {
      // Relative-bearing arrow under the compass, always available.
      const rel = wrapPi(o.bearing - s.plane.heading);
      const cx = W / 2, cy = 96 * u;
      c.save(); c.translate(cx, cy); c.rotate(rel);
      c.fillStyle = '#ffd98a';
      c.beginPath();
      c.moveTo(0, -13 * u); c.lineTo(7 * u, 8 * u); c.lineTo(0, 3 * u); c.lineTo(-7 * u, 8 * u);
      c.closePath(); c.fill();
      c.restore();
      c.fillStyle = INK; c.textAlign = 'center';
      c.font = `${12.5 * u}px ui-monospace, monospace`;
      c.fillText(o.distText, cx, cy + 30 * u);
    }
  }
  cockpit(c, W, H, u, p) {
    // Panel, glareshield, pillars and a yoke that moves with your inputs.
    const panelY = H - 196 * u;
    const grad = c.createLinearGradient(0, panelY, 0, H);
    grad.addColorStop(0, '#2c2f36'); grad.addColorStop(1, '#14161a');
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(0, H); c.lineTo(0, panelY + 40 * u);
    c.quadraticCurveTo(W / 2, panelY - 46 * u, W, panelY + 40 * u);
    c.lineTo(W, H); c.closePath(); c.fill();
    c.strokeStyle = '#c9a45c'; c.lineWidth = 2; c.stroke();
    // Window pillars.
    c.fillStyle = '#1d1f24';
    for (const side of [0, 1]) {
      c.beginPath();
      const x0 = side ? W : 0, x1 = side ? W - 150 * u : 150 * u;
      c.moveTo(x0, 0); c.lineTo(x1, panelY + 30 * u); c.lineTo(x0, panelY + 60 * u);
      c.closePath(); c.fill();
    }
    // Round gauges with live needles.
    const gauge = (cx, cy, r, frac, label, color) => {
      c.fillStyle = '#0c0e12';
      c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#8a8f98'; c.lineWidth = 2; c.stroke();
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
        c.strokeStyle = i % 5 === 0 ? '#fff' : '#9aa0a8';
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
        c.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
        c.stroke();
      }
      const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
      c.strokeStyle = color; c.lineWidth = 3.4;
      c.beginPath(); c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); c.stroke();
      c.fillStyle = '#cfe2ec'; c.textAlign = 'center';
      c.font = `bold ${11 * u}px Georgia, serif`;
      c.fillText(label, cx, cy + r * 0.62);
    };
    const gy = H - 104 * u, gr = 44 * u;
    gauge(W / 2 - 300 * u, gy, gr, p.speed * 1.944 / 200, 'KNOTS', '#ffb04a');
    gauge(W / 2 - 196 * u, gy, gr, (p.pos[1] * 3.281 % 1000) / 1000, 'ALT ×1000', '#7ec8e8');
    gauge(W / 2 + 196 * u, gy, gr, p.throttle, 'THROTTLE', '#8fe388');
    gauge(W / 2 + 300 * u, gy, gr, p.fuel / p.fuelMax, 'FUEL', p.fuel < 14 ? WARN : '#ffd98a');
    // Yoke.
    const yx = W / 2, yy = H - 66 * u;
    c.save();
    c.translate(yx, yy); c.rotate(p.roll * 0.8);
    c.strokeStyle = '#3a3e46'; c.lineWidth = 13 * u; c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-86 * u, -16 * u); c.quadraticCurveTo(0, 26 * u, 86 * u, -16 * u);
    c.stroke();
    c.fillStyle = '#8c1f1a';
    c.beginPath(); c.arc(0, 8 * u, 17 * u, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffd98a'; c.textAlign = 'center';
    c.font = `bold ${13 * u}px Georgia, serif`;
    c.fillText('TW', 0, 13 * u);
    c.restore();
  }
  helpCard(c, W, H, u) {
    const w = 560 * u, h = 330 * u, x = W / 2 - w / 2, y = H / 2 - h / 2;
    c.fillStyle = 'rgba(8,26,42,0.92)';
    c.beginPath(); c.roundRect(x, y, w, h, 14 * u); c.fill();
    c.strokeStyle = '#c9a45c'; c.stroke();
    c.fillStyle = '#ffd98a'; c.textAlign = 'left';
    c.font = `bold ${21 * u}px Georgia, serif`;
    c.fillText('Flying the Tidewind', x + 28 * u, y + 42 * u);
    c.fillStyle = DIM;
    c.font = `${15.5 * u}px Georgia, serif`;
    const lines = [
      '↑ ↓ pitch      ← → bank      A / D rudder',
      'Shift / Ctrl or W / S throttle      1–0 set throttle',
      'G gear      F flaps      B brakes      Space drop / douse',
      'C camera: chase · cockpit · wing',
      'Drag mouse to look · hold right mouse to steer',
      'P pause      H help      M mute      R restart      Esc hangar',
      '',
      'Rotate past 55 kt. Flare at 45–55 kt, gear down,',
      'sink under 300 fpm for a greaser. Stall horn =',
      'nose down and power up, in that order.',
    ];
    lines.forEach((line, i) => c.fillText(line, x + 28 * u, y + (80 + i * 25) * u));
  }
}
