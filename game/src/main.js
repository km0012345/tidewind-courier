// Tidewind Courier — game orchestration: input, sorties, cameras, scoring,
// career bookkeeping and the render loop. Modules do the specialist work:
// archipelago (world), flight (physics), models/geometry (meshes),
// renderer (WebGL), hud (instruments), audio (synth), missions (career).

import { clamp, deg, forwardVec, matModel, matTranslateScale, upVec, V, wrapPi } from './math.js';
import { heightAt, LIGHTHOUSE, RUNWAYS, cloudField } from './archipelago.js';
import { buildAircraft, buildCloudPuff, buildCrate, buildGate, buildRunways,
         buildScenery, buildSea, buildTerrain } from './models.js';
import { Renderer } from './renderer.js';
import { Plane, Particles } from './flight.js';
import { Hud } from './hud.js';
import { SoundBank } from './audio.js';
import { MISSIONS, REFITS, ACHIEVEMENTS, loadCareer, saveCareer, award, logLine } from './missions.js';
import { MeshBuilder } from './geometry.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const shot = params.get('shot');

const renderer = new Renderer($('gl'));
const hud = new Hud($('hud'));
const sound = new SoundBank();
const career = loadCareer();

const meshes = {
  terrain: renderer.upload(buildTerrain()),
  sea: renderer.upload(buildSea()),
  scenery: renderer.upload(buildScenery()),
  runways: renderer.upload(buildRunways()),
  gateNext: renderer.upload(buildGate([1.0, 0.72, 0.18])),
  gateTodo: renderer.upload(buildGate([0.55, 0.75, 0.9])),
  gateDone: renderer.upload(buildGate([0.35, 0.9, 0.45])),
  crate: renderer.upload(buildCrate()),
  cloud: renderer.upload(buildCloudPuff()),
  beacon: (() => { const m = new MeshBuilder();
    m.cylinder(0, 0, 0, 7, 420, 14, [1.0, 0.82, 0.35]); return renderer.upload(m); })(),
  dropRing: (() => { const m = new MeshBuilder();
    m.ring(0, 0, 0, 55, 2.4, 36, [1.0, 0.45, 0.2]); return renderer.upload(m); })(),
};
const clouds = cloudField();
const particles = new Particles();

let plane = new Plane(career.refits);
let aircraftMesh = null, aircraftKey = '';
let mode = 'title';            // title | flying | debrief
let mission = MISSIONS[0];
let selectedMission = MISSIONS[0];
let cameraMode = 'chase';
let paused = false, help = false;
let time = 0, score = 0, message = '', messageUntil = 0;
let objective = null;
let lookYaw = 0, lookPitch = 0;
let camPos = [0, 200, 0];
let crate = null;              // falling cargo {pos, vel, landed}
let waterLoad = 0;
let sortie = null;             // per-mission progress
let debriefShown = false;
const keys = new Set();
const mouse = { down: false, steer: false, x: 0, y: 0, sx: 0, sy: 0 };

const RING_CENTRE = [1350, 1250];
function ringCourse() {
  const gates = [];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + 0.4;
    const x = RING_CENTRE[0] + Math.cos(a) * 760;
    const z = RING_CENTRE[1] + Math.sin(a) * 760;
    // Travel direction along the course, as a compass heading.
    gates.push({ pos: [x, Math.max(heightAt(x, z) + 95, 175 + (i % 3) * 55), z],
                 heading: Math.atan2(-Math.sin(a), -Math.cos(a)) });
  }
  return gates;
}
const FIRE_SPOTS = [[80, -1620], [520, -1750], [-120, -1350]]
  .map(([x, z]) => ({ pos: [x, heightAt(x, z), z], out: false, strength: 1 }));
const RESCUE_POINT = [LIGHTHOUSE.x + 330, 0, LIGHTHOUSE.z + 260];
RESCUE_POINT[1] = heightAt(RESCUE_POINT[0], RESCUE_POINT[2]);
const DROP_ZONE = [560, 0, -1420];
DROP_ZONE[1] = heightAt(DROP_ZONE[0], DROP_ZONE[2]);

function toast(text, secs = 3.2) {
  message = text;
  messageUntil = performance.now() / 1000 + secs;
  const el = $('toast');
  el.textContent = text;
  el.style.opacity = 1;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.style.opacity = 0; }, secs * 1000);
}

function newSortie(m) {
  mission = m;
  plane = new Plane(career.refits);
  particles.items = [];
  crate = null; waterLoad = 0; score = 0; time = 0;
  paused = false; debriefShown = false;
  sortie = { stage: 0, gates: ringCourse(), gateIndex: 0, gatesClean: 0,
             fires: FIRE_SPOTS.map(f => ({ ...f })), visited: new Set(),
             pickedUp: false, dropped: false, done: false, airborne: false,
             bestGrade: 0 };
  if (m.start === 'air')
    plane.placeAirborne(-2400, 340, 1500, 0.9, 52);
  cameraMode = 'chase';
  mode = 'flying';
  $('title').classList.add('hidden');
  $('debrief').classList.add('hidden');
  toast(m.name + ' — ' + (m.start === 'air' ? 'you have the controls' : 'throttle up, rotate at 55 kt'), 4);
  updateObjective();
}

function objectiveTarget() {
  if (!sortie) return null;
  const home = RUNWAYS[0];
  switch (mission.kind) {
    case 'rings':
      if (sortie.gateIndex < sortie.gates.length)
        return { pos: sortie.gates[sortie.gateIndex].pos,
                 label: `Gate ${sortie.gateIndex + 1} of 8 — thread the gold ring` };
      return { pos: [home.x, heightAt(home.x, home.z), home.z], label: 'Course clear — land at Home Strip' };
    case 'rescue':
      if (!sortie.pickedUp)
        return { pos: RESCUE_POINT, label: 'Land on the flat by the lighthouse, stop to pick up the keeper' };
      return { pos: [home.x, heightAt(home.x, home.z), home.z], label: 'Keeper aboard — bring him home to Home Strip' };
    case 'cargo':
      if (!sortie.dropped)
        return { pos: DROP_ZONE, label: 'Drop the crate (Space) into the orange ring at Palm Shoal Town' };
      return { pos: [home.x, heightAt(home.x, home.z), home.z], label: 'Crate away — return and land at Home Strip' };
    case 'fire': {
      const fire = sortie.fires.find(f => !f.out);
      if (fire) return { pos: fire.pos,
        label: waterLoad > 0.1 ? 'Water aboard — douse the fire front (Space)'
                               : 'Skim low over the sea, gear up, to scoop water' };
      return { pos: [home.x, heightAt(home.x, home.z), home.z], label: 'All fires out — land at Home Strip' };
    }
    case 'tour': {
      const next = RUNWAYS.find((rw, i) => i > 0 && !sortie.visited.has(i));
      if (next) return { pos: [next.x, heightAt(next.x, next.z), next.z],
        label: `Land at ${next.name} (${sortie.visited.size} of 3 strips visited)` };
      return { pos: [home.x, heightAt(home.x, home.z), home.z], label: 'Tour complete — final landing at Home Strip' };
    }
    default:
      return { pos: [home.x, heightAt(home.x, home.z), home.z],
               label: 'Free flight — land anywhere to log it, Esc for the hangar' };
  }
}
function updateObjective() {
  const t = objectiveTarget();
  if (!t) { objective = null; return; }
  const dx = t.pos[0] - plane.pos[0], dz = t.pos[2] - plane.pos[2];
  const dist = Math.hypot(dx, dz);
  objective = { ...t, dist,
    bearing: Math.atan2(dx, -dz),
    distText: dist > 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m' };
}

function finishSortie(success, headline, detail) {
  if (debriefShown) return;
  debriefShown = true;
  mode = 'debrief';
  const mins = Math.floor(time / 60), secs = Math.floor(time % 60);
  let pay = 0;
  if (success) {
    pay = mission.pay + Math.max(0, score);
    career.credits += pay;
    if (mission.kind !== 'free') {
      const prev = career.bestTimes[mission.id];
      if (!prev || time < prev) career.bestTimes[mission.id] = Math.round(time);
    }
  }
  career.sorties++;
  const earned = [];
  const tryAward = id => { const a = award(career, id); if (a) earned.push(a.name); };
  if (success) tryAward('first');
  if (sortie.bestGrade >= 90) tryAward('grease');
  if (mission.kind === 'rings' && sortie.gateIndex >= 8) tryAward('rings8');
  if (mission.kind === 'rescue' && success) tryAward('hero');
  if (mission.kind === 'fire' && success) tryAward('firefighter');
  if (mission.kind === 'tour' && success) tryAward('tourist');
  if (career.credits >= 2000) tryAward('rich');
  if (career.sorties >= 10) tryAward('veteran');
  logLine(career, `${success ? '✓' : '✗'} ${mission.name} — ${headline} (${mins}:${String(secs).padStart(2, '0')})`
    + (pay ? ` +${pay} cr` : ''));
  saveCareer(career);
  if (success) sound.fanfare(); else sound.thump(1);
  $('debTitle').textContent = headline;
  $('debBody').textContent = detail;
  $('debStats').innerHTML =
    `Time <b>${mins}:${String(secs).padStart(2, '0')}</b> · Score <b>${score}</b>`
    + (pay ? ` · Earned <b>${pay} credits</b>` : '')
    + `<br>Best landing grade <b>${sortie.bestGrade || '—'}</b> · Hull <b>${Math.round(plane.hull)}%</b>`
    + ` · Fuel left <b>${Math.round(plane.fuel)}</b>`
    + (earned.length ? `<br>🏅 Achievement: <b>${earned.join(', ')}</b>` : '')
    + `<br>Balance <b>${career.credits} credits</b> · Sorties <b>${career.sorties}</b>`;
  $('debrief').classList.remove('hidden');
  renderHangar();
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev.type === 'liftoff') { sortie.airborne = true; toast('Airborne — gear up with G when ready'); }
    if (ev.type === 'splash') {
      sound.splash();
      particles.burst(plane.pos, 3, 6, 0.8, 3.2, [0.75, 0.9, 1, 0.8], 7);
    }
    if (ev.type === 'touchdown') {
      career.landings++;
      sortie.bestGrade = Math.max(sortie.bestGrade, ev.grade);
      career.bestGrade = Math.max(career.bestGrade, ev.grade);
      sound.thump(clamp(-ev.sink / 5, 0.25, 1));
      particles.burst([plane.pos[0], plane.pos[1] - 1.6, plane.pos[2]], 16, 5, 1.1, 2.6,
        ev.surface === 'water' ? [0.8, 0.92, 1, 0.85] : [0.82, 0.78, 0.66, 0.7], 3);
      toast(`Touchdown ${ev.grade}/100 — ${ev.verdict}`, 3.6);
      if (mission.kind === 'tour' && ev.runway > 0 && !sortie.visited.has(ev.runway)) {
        sortie.visited.add(ev.runway);
        score += 120;
        sound.chime();
        toast(`${RUNWAYS[ev.runway].name} visited (${sortie.visited.size}/3) +120`, 3.6);
      }
      // Home arrival completes a sortie whose work is done.
      const workDone = mission.kind === 'free' ? sortie.airborne
        : mission.kind === 'rings' ? sortie.gateIndex >= 8
        : mission.kind === 'rescue' ? sortie.pickedUp
        : mission.kind === 'cargo' ? sortie.dropped
        : mission.kind === 'fire' ? sortie.fires.every(f => f.out)
        : sortie.visited.size >= 3;
      if (workDone && (ev.runway === 0 || mission.kind === 'free') && !ev.crash) {
        score += ev.grade * 2;
        setTimeout(() => finishSortie(true, 'Sortie complete',
          `${mission.name} flown and brought home. The kettle at Port Sable is already on.`), 1400);
      }
    }
    if (ev.type === 'crash') {
      particles.burst(plane.pos, 70, 13, 2.2, 4.2, [1, 0.55, 0.2, 0.9], 9);
      particles.burst(plane.pos, 50, 8, 3, 5, [0.25, 0.24, 0.24, 0.75], 6);
      setTimeout(() => finishSortie(false, 'She is down',
        'The Tidewind is bent, the pilot is sheepish, and the insurance man is already rowing out. Fly again?'), 1600);
    }
  }
}

function dropAction() {
  if (mode !== 'flying' || plane.onGround) return;
  if (mission.kind === 'cargo' && !sortie.dropped && !crate) {
    const f = forwardVec(plane.heading, plane.pitch);
    crate = { pos: [...plane.pos], vel: [f[0] * plane.speed, plane.vy, f[2] * plane.speed], landed: false };
    toast('Crate away!');
    sound.click();
  } else if (mission.kind === 'fire' && waterLoad > 0.1) {
    waterLoad = 0;
    const f = forwardVec(plane.heading, plane.pitch);
    for (let i = 0; i < 90; i++)
      particles.spawn(plane.pos[0], plane.pos[1] - 1, plane.pos[2],
        f[0] * plane.speed * 0.85 + (Math.random() - 0.5) * 7,
        -3 - Math.random() * 5,
        f[2] * plane.speed * 0.85 + (Math.random() - 0.5) * 7,
        2.6, 4.6, [0.55, 0.8, 1, 0.75], -7, 0.12);
    sound.splash();
    const fire = sortie.fires.find(fr => !fr.out
      && Math.hypot(fr.pos[0] - plane.pos[0], fr.pos[2] - plane.pos[2]) < 260
      && plane.pos[1] - fr.pos[1] < 240);
    if (fire) {
      fire.out = true;
      score += 180;
      sound.chime();
      particles.burst([fire.pos[0], fire.pos[1] + 14, fire.pos[2]], 60, 12, 2.4, 6,
        [0.9, 0.95, 1, 0.8], 10);
      toast(`Fire front doused! (${sortie.fires.filter(f => f.out).length}/3) +180`);
    } else toast('Water away — but no fire beneath. Aim lower, closer.');
  } else if (mission.kind === 'fire') {
    toast('Tank empty — skim the sea low with gear up to scoop');
  }
}

function stepMission(dt) {
  const p = plane;
  if (!p.onGround) sortie.airborne = true;
  if (mission.kind === 'rings' && sortie.gateIndex < sortie.gates.length) {
    const gate = sortie.gates[sortie.gateIndex];
    const d = V.dist(p.pos, gate.pos);
    if (d < 30) {
      const centred = d < 15;
      sortie.gateIndex++;
      score += centred ? 90 : 55;
      if (centred) sortie.gatesClean++;
      sound.chime();
      particles.burst(gate.pos, 34, 11, 1.2, 3.4, [1, 0.85, 0.4, 0.95], 3);
      toast(centred ? `Gate ${sortie.gateIndex}/8 — dead centre! +90`
                    : `Gate ${sortie.gateIndex}/8 +55`);
    }
  }
  if (mission.kind === 'rescue' && !sortie.pickedUp && p.onGround && p.speed < 2.5
      && Math.hypot(p.pos[0] - RESCUE_POINT[0], p.pos[2] - RESCUE_POINT[2]) < 300) {
    sortie.pickedUp = true;
    score += 150;
    sound.chime();
    toast('Keeper aboard, thermos and all. Take him home. +150', 4);
  }
  if (crate && !crate.landed) {
    crate.vel[1] -= 9.81 * dt;
    crate.vel[0] *= Math.max(0, 1 - dt * 0.55);
    crate.vel[2] *= Math.max(0, 1 - dt * 0.55);
    if (crate.vel[1] < -9) crate.vel[1] = -9;   // parachute
    crate.pos[0] += crate.vel[0] * dt;
    crate.pos[1] += crate.vel[1] * dt;
    crate.pos[2] += crate.vel[2] * dt;
    const ground = Math.max(heightAt(crate.pos[0], crate.pos[2]), 0);
    if (crate.pos[1] <= ground + 1.2) {
      crate.pos[1] = ground + 1.2;
      crate.landed = true;
      sortie.dropped = true;
      const d = Math.hypot(crate.pos[0] - DROP_ZONE[0], crate.pos[2] - DROP_ZONE[2]);
      const pts = d < 55 ? 300 : d < 130 ? 190 : d < 280 ? 90 : 25;
      score += pts;
      sound.chime();
      particles.burst(crate.pos, 30, 7, 1.4, 3, [0.9, 0.8, 0.55, 0.9], 5);
      toast(d < 55 ? `Bullseye — crate in the ring! +${pts}`
        : `Crate down ${Math.round(d)} m from the ring +${pts}`, 4);
    }
  }
  if (mission.kind === 'fire') {
    const aglSea = p.pos[1];
    if (!p.onGround && p.gear < 0.3 && aglSea < 26 && aglSea > 3
        && heightAt(p.pos[0], p.pos[2]) < 0 && p.speed > 24) {
      if (waterLoad < 1) {
        waterLoad = Math.min(1, waterLoad + dt * 0.55);
        particles.burst([p.pos[0], 1, p.pos[2]], 4, 6, 0.9, 3.4, [0.8, 0.93, 1, 0.85], 8);
        if (waterLoad >= 1) { toast('Tank full — go douse a fire front'); sound.chime(); }
      }
    }
    for (const fire of sortie.fires) {
      if (fire.out) continue;
      for (let i = 0; i < 3; i++)
        particles.spawn(fire.pos[0] + (Math.random() - 0.5) * 46, fire.pos[1] + 3,
          fire.pos[2] + (Math.random() - 0.5) * 46,
          (Math.random() - 0.5) * 3, 9 + Math.random() * 10, (Math.random() - 0.5) * 3,
          1.7, 6.5, Math.random() < 0.6 ? [1, 0.5, 0.14, 0.85] : [0.3, 0.28, 0.28, 0.6], 3.5, 0.25);
    }
  }
  // Engine smoke when hurt, wingtip vortices in hard turns.
  if (plane.hull < 55 && Math.random() < dt * 22) {
    const f = forwardVec(p.heading, p.pitch);
    particles.spawn(p.pos[0] + f[0] * 4, p.pos[1] + 0.6, p.pos[2] + f[2] * 4,
      -f[0] * 6, 2.4, -f[2] * 6, 1.8, 3.6, [0.22, 0.21, 0.21, 0.7], 1.5);
  }
  if (Math.abs(p.roll) > 0.75 && !p.onGround && Math.random() < dt * 30) {
    const r = [Math.cos(p.heading), 0, Math.sin(p.heading)];
    for (const s of [-1, 1])
      particles.spawn(p.pos[0] + r[0] * 6.2 * s, p.pos[1] + 1.2, p.pos[2] + r[2] * 6.2 * s,
        0, -0.6, 0, 1.1, 2.2, [1, 1, 1, 0.5], 0, 0.6);
  }
  updateObjective();
}

function readInput(dt) {
  const input = { pitch: 0, roll: 0, yaw: 0, throttleDelta: 0 };
  if (keys.has('ArrowUp')) input.pitch -= 1;
  if (keys.has('ArrowDown')) input.pitch += 1;
  if (keys.has('ArrowLeft')) input.roll -= 1;
  if (keys.has('ArrowRight')) input.roll += 1;
  if (keys.has('KeyA')) input.yaw -= 1;
  if (keys.has('KeyD')) input.yaw += 1;
  if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyW')) input.throttleDelta += 1;
  if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyS')) input.throttleDelta -= 1;
  plane.brakes = keys.has('KeyB');
  if (mouse.steer) {
    input.roll += clamp((mouse.x - mouse.sx) / 160, -1, 1);
    input.pitch += clamp((mouse.sy - mouse.y) / 160, -1, 1);
  }
  return input;
}

function cameraPose(dt) {
  const p = plane;
  const f = forwardVec(p.heading + lookYaw, p.pitch + lookPitch);
  if (cameraMode === 'cockpit') {
    const eye = [p.pos[0] + forwardVec(p.heading, p.pitch)[0] * 1.7,
                 p.pos[1] + 2.05,
                 p.pos[2] + forwardVec(p.heading, p.pitch)[2] * 1.7];
    return { eye, dir: f, up: upVec(p.heading, p.pitch, p.roll * 0.92) };
  }
  if (cameraMode === 'wing') {
    const r = [Math.cos(p.heading), 0, Math.sin(p.heading)];
    const eye = [p.pos[0] + r[0] * 7.4, p.pos[1] + 2.0, p.pos[2] + r[2] * 7.4];
    const target = [p.pos[0] + forwardVec(p.heading, p.pitch)[0] * 60,
                    p.pos[1] - 4, p.pos[2] + forwardVec(p.heading, p.pitch)[2] * 60];
    return { eye, dir: V.norm(V.sub(target, eye)), up: [0, 1, 0] };
  }
  // Chase: smoothed, lags in turns, rises with speed.
  const back = 21 + p.speed * 0.09;
  const bf = forwardVec(p.heading, p.pitch * 0.55);
  const want = [p.pos[0] - bf[0] * back, p.pos[1] - bf[1] * back + 6.2, p.pos[2] - bf[2] * back];
  const k = dt > 0 ? 1 - Math.exp(-dt * 4.2) : 1;
  camPos = [camPos[0] + (want[0] - camPos[0]) * k,
            camPos[1] + (want[1] - camPos[1]) * k,
            camPos[2] + (want[2] - camPos[2]) * k];
  const minY = Math.max(heightAt(camPos[0], camPos[2]), 0) + 2.4;
  if (camPos[1] < minY) camPos[1] = minY;
  const lookAt = [p.pos[0] + forwardVec(p.heading, p.pitch)[0] * 26,
                  p.pos[1] + 1.5, p.pos[2] + forwardVec(p.heading, p.pitch)[2] * 26];
  const dir = lookYaw || lookPitch ? f : V.norm(V.sub(lookAt, camPos));
  return { eye: camPos, dir, up: upVec(p.heading, 0, p.roll * 0.35) };
}

function projectToScreen(pos, pose) {
  // Cheap pinhole projection for the avionics marker.
  const rel = V.sub(pos, pose.eye);
  const fwd = V.norm(pose.dir);
  const right = V.norm(V.cross(fwd, pose.up));
  const up = V.cross(right, fwd);
  const z = V.dot(rel, fwd);
  if (z < 4) return null;
  const f = 1 / Math.tan(1.12 / 2);
  const sx = (V.dot(rel, right) * f / (z * renderer.aspect) * 0.5 + 0.5) * innerWidth;
  const sy = (0.5 - V.dot(rel, up) * f / z * 0.5) * innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  return [sx * dpr, sy * dpr, false];
}

function drawScene(dt) {
  const pose = cameraPose(dt);
  renderer.begin(pose.eye, pose.dir, pose.up);
  renderer.draw(meshes.sea);
  renderer.draw(meshes.terrain);
  renderer.draw(meshes.runways);
  renderer.draw(meshes.scenery);
  // Clouds drift with the wind.
  for (const cl of clouds) {
    cl.x += dt * cl.drift;
    if (cl.x > 5600) cl.x = -5600;
    if (V.dist(cl ? [cl.x, cl.y, cl.z] : [0,0,0], pose.eye) > 7000) continue;
    renderer.draw(meshes.cloud, matTranslateScale([cl.x, cl.y, cl.z], cl.s), 0.94, 0.92);
  }
  if (mission.kind === 'rings' && sortie) {
    sortie.gates.forEach((gate, i) => {
      const mesh = i < sortie.gateIndex ? meshes.gateDone
        : i === sortie.gateIndex ? meshes.gateNext : meshes.gateTodo;
      const pulse = i === sortie.gateIndex ? 1 + Math.sin(performance.now() / 280) * 0.05 : 1;
      renderer.draw(mesh, matModel(gate.pos, gate.heading, 0, 0, pulse),
                    i === sortie.gateIndex ? 1 : 0.75);
    });
  }
  if (objective && mode !== 'title') {
    const base = [objective.pos[0], Math.max(heightAt(objective.pos[0], objective.pos[2]), 0), objective.pos[2]];
    renderer.draw(meshes.beacon, matTranslateScale(base, 1), 0.16, 1);
  }
  if (mission.kind === 'cargo' && !sortie.dropped)
    renderer.draw(meshes.dropRing,
      matModel([DROP_ZONE[0], DROP_ZONE[1] + 1.2, DROP_ZONE[2]], 0, Math.PI / 2, 0), 0.95, 0.4);
  if (crate) renderer.draw(meshes.crate, matModel(crate.pos, time * 0.7, 0, Math.sin(time * 2) * 0.2));
  // Aircraft (rebuilt when gear/flaps/prop phase change).
  const key = `${Math.round(plane.gear * 12)}|${plane.flaps}|${Math.floor(plane.propAngle / 0.9)}`;
  if (key !== aircraftKey) {
    if (aircraftMesh) renderer.free(aircraftMesh);
    aircraftMesh = renderer.upload(buildAircraft(plane.gear, plane.propAngle, plane.flaps));
    aircraftKey = key;
  }
  if (cameraMode !== 'cockpit')
    renderer.draw(aircraftMesh, matModel(plane.pos, plane.heading, plane.pitch, plane.roll));
  else
    renderer.draw(aircraftMesh, matModel(
      [plane.pos[0], plane.pos[1] - 0.35, plane.pos[2]], plane.heading, plane.pitch, plane.roll));
  renderer.drawParticles(particles.data, particles.fill());
  return pose;
}

let lastTs = 0, titleOrbit = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
  lastTs = ts;
  const wind = [Math.sin(ts / 26000) * 3.2 + 1.6, Math.cos(ts / 34000) * 2.4];
  if (mode === 'title') {
    // Slow orbit over Home Isle behind the hangar card.
    titleOrbit += dt * 0.045;
    plane.placeAirborne(-1500 + Math.cos(titleOrbit) * 900, 300,
                        900 + Math.sin(titleOrbit) * 900, -titleOrbit - Math.PI / 2, 48);
    plane.throttle = 0.6;
    plane.propAngle += dt * 30;
    const pose = cameraPose(dt);
    renderer.begin(pose.eye, pose.dir, pose.up);
    renderer.draw(meshes.sea); renderer.draw(meshes.terrain);
    renderer.draw(meshes.runways); renderer.draw(meshes.scenery);
    for (const cl of clouds)
      renderer.draw(meshes.cloud, matTranslateScale([cl.x, cl.y, cl.z], cl.s), 0.94, 0.92);
    const key = `title|${Math.floor(plane.propAngle / 0.9)}`;
    if (key !== aircraftKey) {
      if (aircraftMesh) renderer.free(aircraftMesh);
      aircraftMesh = renderer.upload(buildAircraft(0, plane.propAngle, 0));
      aircraftKey = key;
    }
    renderer.draw(aircraftMesh, matModel(plane.pos, plane.heading, 0.03, 0.28));
    hud.draw({ plane: null });
    return;
  }
  if (mode === 'flying' && !paused) {
    time += dt;
    const input = readInput(dt);
    const events = plane.step(dt, input, wind) || [];
    handleEvents(events);
    stepMission(dt);
    particles.step(dt);
    sound.update(plane.throttle, plane.speed, plane.stalled, !plane.crashed);
  }
  const pose = drawScene(mode === 'flying' && !paused ? dt : 0);
  if (objective) objective.screen = projectToScreen(objective.pos, pose);
  hud.draw({
    plane, missionName: mission.name, objective, time, score,
    camera: cameraMode, paused, help,
    avionics: career.refits.includes('avionics'),
    windText: career.refits.includes('avionics')
      ? `WIND ${Math.round(Math.hypot(wind[0], wind[1]) * 1.944)}kt` : '',
    message: performance.now() / 1000 < messageUntil ? '' : '',
  });
}

// ---- Hangar UI -------------------------------------------------------------
function renderHangar() {
  $('career').innerHTML =
    `Balance <b>${career.credits} credits</b> · Sorties <b>${career.sorties}</b>`
    + ` · Landings <b>${career.landings}</b> · Best grade <b>${career.bestGrade || '—'}</b>`
    + ` · Achievements <b>${career.achievements.length}/${ACHIEVEMENTS.length}</b>`;
  const box = $('missions');
  box.innerHTML = '';
  for (const m of MISSIONS) {
    const b = document.createElement('button');
    b.className = 'mission' + (m === selectedMission ? ' sel' : '');
    const best = career.bestTimes[m.id];
    b.innerHTML = `<b>${m.name}</b><span>${m.brief}</span>`
      + `<em>${m.pay ? m.pay + ' credits + score' : 'no pay, pure joy'}`
      + `${best ? ' · best ' + Math.floor(best / 60) + ':' + String(best % 60).padStart(2, '0') : ''}</em>`;
    b.onclick = () => { selectedMission = m; sound.ensure(); sound.click(); renderHangar(); };
    box.appendChild(b);
  }
  const shop = $('shop');
  shop.innerHTML = '';
  for (const r of REFITS) {
    const owned = career.refits.includes(r.id);
    const b = document.createElement('button');
    b.disabled = owned || career.credits < r.cost;
    b.innerHTML = `<b>${r.name}</b> — ${owned ? 'fitted ✓' : r.cost + ' cr'}<br>${r.desc}`;
    b.onclick = () => {
      if (career.credits < r.cost || owned) return;
      career.credits -= r.cost;
      career.refits.push(r.id);
      logLine(career, `🔧 Fitted ${r.name} (−${r.cost} cr)`);
      saveCareer(career);
      sound.ensure(); sound.chime();
      renderHangar();
    };
    shop.appendChild(b);
  }
  $('log').innerHTML = career.log.length
    ? career.log.map(l => `<div>${l}</div>`).join('')
    : '<div>No sorties yet. The archipelago awaits.</div>';
  $('bestLine').textContent = career.achievements.length
    ? '🏅 ' + career.achievements.map(id => ACHIEVEMENTS.find(a => a.id === id)?.name).join(' · ')
    : '';
}
$('fly').onclick = () => { sound.ensure(); sound.click(); newSortie(selectedMission); };
$('againBtn').onclick = () => { sound.ensure(); newSortie(mission); };
$('hangarBtn').onclick = () => {
  mode = 'title';
  $('debrief').classList.add('hidden');
  $('title').classList.remove('hidden');
  renderHangar();
};
$('howBtn').onclick = () => $('how').classList.toggle('hidden');
$('soundBtn').onclick = e => {
  sound.ensure();
  sound.setMuted(!sound.muted);
  e.target.textContent = 'Sound: ' + (sound.muted ? 'off' : 'on');
};

// ---- Input -----------------------------------------------------------------
addEventListener('keydown', e => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (mode !== 'flying') return;
  sound.ensure();
  if (e.code === 'KeyG') {
    plane.gearTarget = plane.gearTarget > 0.5 ? 0 : 1;
    toast(plane.gearTarget ? 'Gear coming down' : 'Gear coming up', 1.6);
    sound.click();
  }
  if (e.code === 'KeyF') {
    plane.flaps = plane.flaps === 0 ? 0.5 : plane.flaps < 1 ? 1 : 0;
    toast('Flaps ' + (plane.flaps === 0 ? 'up' : plane.flaps < 1 ? 'half' : 'full'), 1.6);
    sound.click();
  }
  if (e.code === 'KeyC') {
    cameraMode = cameraMode === 'chase' ? 'cockpit' : cameraMode === 'cockpit' ? 'wing' : 'chase';
    toast('Camera: ' + cameraMode, 1.6);
  }
  if (e.code === 'Space') dropAction();
  if (e.code === 'KeyP') paused = !paused;
  if (e.code === 'KeyH') help = !help;
  if (e.code === 'KeyM') sound.setMuted(!sound.muted);
  if (e.code === 'KeyR') newSortie(mission);
  if (e.code === 'Escape') $('hangarBtn').onclick();
  if (/^Digit[0-9]$/.test(e.code)) {
    const n = Number(e.code.slice(5));
    plane.throttle = n === 0 ? 1 : n / 10;
  }
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('contextmenu', e => e.preventDefault());
$('gl').addEventListener('mousedown', e => {
  sound.ensure();
  mouse.down = true;
  mouse.steer = e.button === 2;
  mouse.sx = mouse.x = e.clientX;
  mouse.sy = mouse.y = e.clientY;
});
addEventListener('mousemove', e => {
  mouse.x = e.clientX; mouse.y = e.clientY;
  if (mouse.down && !mouse.steer) {
    lookYaw = clamp((e.clientX - mouse.sx) / 320, -1.6, 1.6);
    lookPitch = clamp((mouse.sy - e.clientY) / 320, -0.7, 0.7);
  }
});
addEventListener('mouseup', () => {
  mouse.down = false; mouse.steer = false;
  lookYaw = 0; lookPitch = 0;
});
addEventListener('resize', () => { renderer.resize(); hud.resize(); });

// ---- Screenshot staging (?shot=chase|cockpit|fire|landing) -----------------
if (shot) {
  const setups = {
    chase: () => {
      newSortie(MISSIONS[0]);
      plane.placeAirborne(1340, 300, 2240, -1.17, 58);
      plane.roll = 0.25; plane.pitch = 0.05; plane.throttle = 0.85;
      sortie.gateIndex = 2;
      score = 180; time = 74;
    },
    cockpit: () => {
      newSortie(MISSIONS[2]);
      plane.placeAirborne(-500, 260, -500, 0.86, 54);
      plane.roll = -0.18; plane.throttle = 0.78;
      cameraMode = 'cockpit';
      score = 0; time = 96;
    },
    fire: () => {
      newSortie(MISSIONS[3]);
      plane.placeAirborne(290, 195, -1550, 0.86, 56);
      plane.roll = 0.3; plane.throttle = 0.9;
      waterLoad = 1; score = 180; time = 142;
      sortie.fires[0].out = true;
    },
    landing: () => {
      newSortie(MISSIONS[0]);
      const rw = RUNWAYS[0];
      plane.placeAirborne(rw.x + 40, heightAt(rw.x, rw.z) + 46, rw.z + 560, 0, 34);
      plane.gear = plane.gearTarget = 1;
      plane.flaps = 1; plane.throttle = 0.32; plane.pitch = -0.04;
      sortie.gateIndex = 8; score = 640; time = 231;
    },
  };
  (setups[shot] || setups.chase)();
  camPos = [plane.pos[0] - forwardVec(plane.heading, 0)[0] * 24,
            plane.pos[1] + 7,
            plane.pos[2] - forwardVec(plane.heading, 0)[2] * 24];
  updateObjective();
  message = ''; document.getElementById('toast').style.opacity = 0;
}
renderHangar();
requestAnimationFrame(frame);
window.__tidewind = { get plane() { return plane; }, get mode() { return mode; },
                      get score() { return score; }, newSortie, MISSIONS };
