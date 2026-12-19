// Arcade-but-honest flight model: throttle, pitch, roll, rudder, stall,
// ground effect, gear/flap drag, fuel burn, wind and graded touchdowns.

import { clamp, forwardVec, wrapPi } from './math.js';
import { heightAt, onRunway, runwayFrame, RUNWAYS, surfaceAt, WORLD } from './archipelago.js';

export class Plane {
  constructor(refits = []) {
    this.refits = new Set(refits);
    this.reset();
  }
  reset() {
    const rw = RUNWAYS[0];
    const fx = Math.sin(rw.hdg), fz = -Math.cos(rw.hdg);
    this.pos = [rw.x - fx * (rw.len / 2 - 70), heightAt(rw.x, rw.z) + 2.1, rw.z - fz * (rw.len / 2 - 70)];
    this.heading = rw.hdg;
    this.pitch = 0; this.roll = 0;
    this.speed = 0;               // m/s along the nose
    this.vy = 0;                  // vertical speed m/s
    this.throttle = 0;
    this.gear = 1; this.gearTarget = 1;
    this.flaps = 0;               // 0, 0.5, 1
    this.brakes = false;
    this.fuel = this.fuelMax;
    this.damage = { engine: 0, wing: 0, gear: 0, hull: 0 };
    this.onGround = true;
    this.stalled = false;
    this.propAngle = 0;
    this.groundSpeed = 0;
    this.lastTouchdown = null;
    this.crashed = false;
    this.sinkRate = 0;
  }
  get fuelMax() { return this.refits.has('tank') ? 160 : 100; }
  get stallSpeed() { return (this.refits.has('flaps') ? 17.5 : 20) - this.flaps * 4.5; }
  get hull() {
    const d = this.damage;
    return clamp(100 - d.hull - d.wing * 0.6 - d.gear * 0.4 - d.engine * 0.5, 0, 100);
  }
  placeAirborne(x, y, z, heading, speed) {
    this.pos = [x, y, z];
    this.heading = heading;
    this.speed = speed;
    this.throttle = 0.72;
    this.gear = this.gearTarget = 0;
    this.onGround = false;
    this.pitch = 0.02; this.roll = 0; this.vy = 0;
  }
  // input: {pitch, roll, yaw, throttleDelta} each roughly -1..1
  step(dt, input, wind) {
    if (this.crashed) { this.propAngle += dt * 2; return null; }
    const events = [];
    const armour = this.refits.has('armour') ? 0.5 : 1;
    this.throttle = clamp(this.throttle + input.throttleDelta * dt * 0.55, 0, 1);
    if (this.fuel <= 0) this.throttle = 0;
    this.fuel = Math.max(0, this.fuel - dt * (0.14 + this.throttle * 0.85));
    this.gear += clamp(this.gearTarget - this.gear, -dt * 0.45, dt * 0.45);
    this.propAngle += dt * (4 + this.throttle * 55);

    const authority = clamp(this.speed / 34, 0.12, 1.15);
    if (!this.onGround) {
      this.roll += input.roll * dt * 1.9 * authority;
      this.roll -= this.roll * dt * 0.55;                 // gentle self-level
      this.roll = clamp(this.roll, -1.35, 1.35);
      this.pitch += input.pitch * dt * 0.85 * authority;
      this.pitch = clamp(this.pitch, -0.85, 0.75);
      // Banked lift turns the nose; rudder adds a flat skid.
      this.heading += Math.tan(this.roll) * 9.81 / Math.max(this.speed, 16) * dt;
      this.heading += input.yaw * dt * 0.32 * authority;
      this.roll += input.yaw * dt * 0.18;
    } else {
      this.roll *= Math.max(0, 1 - dt * 6);
      this.pitch *= Math.max(0, 1 - dt * 6);
      // Nosewheel steering fades as the rudder takes over.
      this.heading += input.yaw * dt * clamp(this.speed / 22, 0, 0.55);
      this.heading += input.roll * dt * clamp(this.speed / 30, 0, 0.4);
      if (input.pitch > 0 && this.speed > this.stallSpeed + 3) this.pitch = Math.min(0.24, this.pitch + dt * 0.5);
    }
    this.heading = wrapPi(this.heading);

    // Speed: thrust vs drag vs gravity along the flight path.
    const thrust = this.throttle * (this.refits.has('engine') ? 15.5 : 13.2)
      * (1 - this.damage.engine / 160);
    const dragK = 0.00115 + this.gear * 0.00045 + this.flaps * 0.0009
      + Math.abs(this.roll) * 0.0006;
    let accel = thrust - dragK * this.speed * this.speed
      - Math.sin(this.pitch) * 9.81 * (this.onGround ? 0.25 : 1);
    if (this.onGround) {
      accel -= 1.1;                                        // rolling friction
      if (this.brakes) accel -= 6.5;
      if (surfaceAt(this.pos[0], this.pos[2]) === 'grass') accel -= 2.2;
    }
    this.speed = Math.max(0, this.speed + accel * dt);

    // Vertical: flight-path climb, trimmed by lift margin over the stall.
    const liftMargin = this.speed / this.stallSpeed;
    this.stalled = !this.onGround && liftMargin < 1.02 && this.speed > 4;
    if (!this.onGround) {
      const pathVy = Math.sin(this.pitch) * this.speed;
      const liftVy = (liftMargin - 1.65) * 3;
      const targetVy = this.stalled
        ? Math.min(pathVy, -6 - (1 - liftMargin) * 22)
        : pathVy + clamp(liftVy, -3.2, 0.5);
      this.vy += (targetVy - this.vy) * Math.min(1, dt * 2.6);
      if (this.stalled) this.pitch -= dt * 0.55;            // nose drops
    } else this.vy = 0;

    const f = forwardVec(this.heading, this.onGround ? 0 : this.pitch);
    const groundH = heightAt(this.pos[0], this.pos[2]);
    const agl = this.pos[1] - groundH;
    // Ground effect: a cushion in the last few metres, kind to flares.
    let vyNow = this.vy;
    if (!this.onGround && agl < 9 && vyNow < 0) vyNow *= 0.55 + agl / 20;
    this.sinkRate = vyNow;
    this.pos[0] += (f[0] * this.speed + wind[0]) * dt;
    this.pos[2] += (f[2] * this.speed + wind[1]) * dt;
    this.pos[1] += vyNow * dt;
    this.pos[0] = clamp(this.pos[0], -WORLD - 500, WORLD + 500);
    this.pos[2] = clamp(this.pos[2], -WORLD - 500, WORLD + 500);
    this.pos[1] = Math.min(this.pos[1], 1500);
    this.groundSpeed = this.speed;

    // Ground contact.
    const surfH = Math.max(heightAt(this.pos[0], this.pos[2]), 0);
    const gearH = 2.1 * this.gear + 0.55;
    if (this.pos[1] <= surfH + gearH) {
      const surface = surfaceAt(this.pos[0], this.pos[2]);
      if (!this.onGround) {
        const td = this.gradeTouchdown(surface, vyNow);
        events.push({ type: 'touchdown', ...td });
        if (td.crash) {
          this.crashed = true;
          events.push({ type: 'crash', surface, grade: td.grade });
        } else {
          const hurt = td.damage * armour;
          if (this.gear < 0.6) this.damage.hull += hurt + 14;
          else if (surface === 'grass' || surface === 'sand') this.damage.gear += hurt;
          else this.damage.hull += hurt * 0.5;
          if (Math.abs(this.roll) > 0.5) this.damage.wing += 12 * armour;
        }
        this.onGround = true;
        this.vy = 0;
      }
      this.pos[1] = surfH + gearH;
      if (surface === 'water' && this.speed > 9) {
        this.damage.hull += dt * 26 * armour;
        events.push({ type: 'splash' });
        this.speed = Math.max(0, this.speed - dt * 14);
      }
      // Liftoff when the wing is flying and the pilot rotates.
      if (!this.crashed && this.speed > this.stallSpeed + 4.5 && input.pitch > 0.05) {
        this.onGround = false;
        this.vy = 1.6;
        this.pos[1] += 0.6;
        events.push({ type: 'liftoff' });
      }
    } else if (agl > gearH + 1.2) {
      this.onGround = false;
    }
    if (this.hull <= 0 && !this.crashed) {
      this.crashed = true;
      events.push({ type: 'crash', surface: 'wreck', grade: 0 });
    }
    return events;
  }
  gradeTouchdown(surface, sink) {
    const rw = onRunway(this.pos[0], this.pos[2]);
    let align = 1, centre = 1;
    if (rw >= 0) {
      const frame = runwayFrame(RUNWAYS[rw], this.pos[0], this.pos[2]);
      align = Math.abs(Math.cos(wrapPi(this.heading - RUNWAYS[rw].hdg)));
      centre = clamp(1 - Math.abs(frame.side) / (RUNWAYS[rw].wid / 2), 0, 1);
    }
    const sinkScore = clamp(1 - Math.max(0, -sink - 0.6) / 4.4
      - Math.max(0, sink - 0.8) / 3, 0, 1); // flying into rising ground is no landing
    const speedScore = clamp(1 - Math.max(0, this.speed - 30) / 42, 0, 1);
    const bankScore = clamp(1 - Math.abs(this.roll) / 0.55, 0, 1);
    let grade = Math.round(100 * (sinkScore * 0.42 + speedScore * 0.2
      + align * 0.16 + centre * 0.12 + bankScore * 0.10));
    if (surface === 'water') grade = Math.min(grade, 18);
    if (surface === 'rock') grade = Math.min(grade, 8);
    if (this.gear < 0.6) grade = Math.min(grade, 32);
    const crash = sink < -7.5 || (surface === 'rock' && this.speed > 18)
      || (surface === 'water' && this.speed > 34) || Math.abs(this.roll) > 1.05;
    const damage = clamp((-sink - 2.2) * 7, 0, 46) + (surface === 'rock' ? 22 : 0);
    const verdict = crash ? 'Wrecked'
      : grade >= 90 ? 'Greased it!' : grade >= 75 ? 'Smooth arrival'
      : grade >= 55 ? 'Firm but fair' : grade >= 35 ? 'Heavy thump' : 'Any landing you walk from…';
    this.lastTouchdown = { grade, verdict, surface, sink, runway: rw };
    return { grade, verdict, surface, sink, runway: rw, crash, damage };
  }
}

export class Particles {
  constructor(max = 2600) {
    this.max = max;
    this.items = [];
    this.data = new Float32Array(max * 8);
  }
  spawn(x, y, z, vx, vy, vz, life, size, color, gravity = 0, drag = 0.4) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({ x, y, z, vx, vy, vz, life, age: 0, size, color, gravity, drag });
  }
  burst(pos, n, speed, life, size, color, up = 2) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * speed;
      this.spawn(pos[0], pos[1], pos[2], Math.cos(a) * r,
        Math.random() * up, Math.sin(a) * r,
        life * (0.5 + Math.random()), size * (0.6 + Math.random() * 0.9), color, -2.5);
    }
  }
  step(dt) {
    const keep = [];
    for (const p of this.items) {
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy += p.gravity * dt;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d; p.vy *= d; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      keep.push(p);
    }
    this.items = keep;
  }
  fill() {
    let n = 0;
    for (const p of this.items) {
      const t = 1 - p.age / p.life;
      const o = n * 8;
      this.data[o] = p.x; this.data[o + 1] = p.y; this.data[o + 2] = p.z;
      this.data[o + 3] = p.color[0]; this.data[o + 4] = p.color[1];
      this.data[o + 5] = p.color[2]; this.data[o + 6] = p.color[3] * Math.min(1, t * 2.2);
      this.data[o + 7] = p.size * (1.6 - t * 0.6);
      n++;
    }
    return n;
  }
}
