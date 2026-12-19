# tidewind-courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/km0012345/tidewind-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/km0012345/tidewind-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Tidewind Courier — Archipelago Flight.** An original flight game in plain
static files: no build step, no libraries, no network requests. One stubborn
bush plane, five procedural islands, three extra strips, a lighthouse, and
every odd job the radio can invent.

## The sorties

- **Kestrel Ring Run** — thread 8 slalom gates around the peak, then land home.
- **Widow Rock Rescue** — land on the grass flat by the lighthouse, pick up
  the keeper, bring him back.
- **Medicine Drop** — drop a parachute crate into the marked ring at Palm
  Shoal Town; low and slow drops land true.
- **Palm Shoal Fire** — scoop water by skimming the sea gear-up, douse three
  fire fronts.
- **Grand Archipelago Tour** — land at all three outlying strips and return,
  watching the fuel gauge.
- **Free Flight** — no radio, no timetable.

## Flying

Keyboard and mouse: arrows pitch/bank, A/D rudder, Shift/Ctrl (or W/S)
throttle, G gear, F flaps, B brakes, Space drop/douse, C camera
(chase · cockpit · wing), mouse drag to look, hold right mouse to steer.
Stall behaviour, ground effect, wind, fuel burn, per-surface damage and
graded touchdowns (sink, speed, alignment, centreline, bank) all count.
Credits buy hangar refits — engine, tank, frame, avionics, flaps, livery —
and a career log with achievements persists between sessions. All sound is
synthesised live with WebAudio; every mesh is built from primitives in code.

## Layout

- `game/index.html` — page, hangar/debrief UI
- `game/src/archipelago.js` — islands, strips, heightfield, scatter
- `game/src/flight.js` — flight model, touchdown grading, particles
- `game/src/models.js` + `geometry.js` — aircraft and scenery meshes
- `game/src/renderer.js` — raw WebGL lambert/fog renderer, sky, particles
- `game/src/hud.js` — instruments, compass, minimap, cockpit panel
- `game/src/missions.js` — sorties, refits, achievements, career save
- `game/src/audio.js` — WebAudio engine/wind/horn/effects
- `game/src/main.js` — input, cameras, scoring, game loop
- `main.ts` / `vendor/makefun-game.ts` — make.fun hand-in (dossier)
- `serve.ts` — local static server; `shots.json` — screenshot staging

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or serve `game/` with any static HTTP server and open it in desktop Chrome.
Screenshot staging: `?shot=chase`, `?shot=cockpit`, `?shot=fire`,
`?shot=landing`.

Hand in locally with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
