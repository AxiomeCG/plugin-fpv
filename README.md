# Pascal FPV

`@pascal-app/plugin-fpv` — fly FPV drones through Pascal buildings, LiDAR scans
and digital twins: rehearse an indoor inspection or a firefighting entry in the
actual building, or just rip a Tiny Whoop through your own design.

## Status: phase 1 — flying inside the Pascal editor (lab host)

| Part | Where | State |
|---|---|---|
| Flight core (pure TS, 1 kHz) | `src/flight/` | rates (Betaflight, KISS; Actual = TODO), model-tuned rate PID + feed-forward, airmode mixer, first-order motors, rotor + body drag, ground effect, prop inflow loss, multi-sphere impulse collisions, crash detection, angle mode |
| Input | `src/input/` | Gamepad API polling, radio calibration wizard (any axis order) ending in Liftoff's Retry / Fine-tune / Save, per-channel fine-tune (axis, Inversed?, Dead zone, Min / Mid / Max, Auto), gamepad preset, keyboard fallback |
| Collision world | `src/collision/` | three-mesh-bvh sphere queries with a per-frame broad phase; breakable glass (one small BVH per pane, breaks above a set impact speed, fly-through without a crash, restored on reset / landing) |
| Runtime | `src/runtime/` | `FlightSession` (framework-free) + `<FlightRuntime>` for R3F |
| Feel | `src/camera/`, `src/audio/`, `src/hud/`, `src/fx/` | fisheye lens + edge speed blur (WebGL), motor sound, battery sag, throttle curve, Liftoff-layout HUD with a modern skin, glass shards + shatter sound |
| Lab | `lab/` → `/sandbox` | training hall (whoop) and a 240 m bando field (5") with trees and grass; rate-response graph, settings |
| Pascal adapter | `src/pascal/` (entry `@pascal-app/plugin-fpv/pascal`) | `PascalFlight` in the viewer canvas: collision world from `sceneRegistry` (+ fallback floor), take-off under the orbit target, exclusive keys, pointer starvation, fake fullscreen, display-rate frames; Esc lands and restores the editor. `fpvPlugin` / `fpvPresentation` for plugin hosts. Gaps in `HOST-API-READINESS.md` |
| Pascal lab | `lab/` → `/pascal` | the real editor (packages from `../editor`, read-only; assets symlinked) with real Pascal content: the editor.pascal.app Starter House template (whoop), the landing-page house in a neighbourhood (cinewhoop), and five featured community projects whose authors allow duplication (credited in the map picker). Doors open with `E` (transient, never saved); the Environment surroundings collide; stairs saved without a slab opening get Pascal's own opening cut through the floors above in the lab's copies, so a drone can fly between floors |

## Run

```bash
bun install && (cd lab && bun install)
bun test                 # flight + input + collision
bun test --todo          # includes the Actual rates contract
bun run dev:lab          # http://127.0.0.1:3012/sandbox  ·  /pascal for the editor
```

Keys: `R` reset · `T` turtle (flip over) · `Space` arm (switch arming) · `M` acro/level ·
`V` FPV / chase view · `E` open / close the door ahead (Pascal) ·
`W`/`S` throttle · `A`/`D` yaw · arrows pitch/roll. Radio and keyboard are both live —
the last one touched flies. For a radio: USB joystick mode, pick it under
**Controller**, **Calibrate**, then **Fine-tune** if needed.

## Model notes

- **Frames.** World is Pascal's (metres, Y-up). Body frame is three.js-native:
  +x right, +y thrust, −z nose — the FPV camera parents straight onto it.
- **Tuning is derived, not guessed.** `autoGains()` linearises each axis around
  hover as an integrator behind the motor lag and solves for a damping ratio, so
  a 25 g whoop and a 650 g five-inch both start with a sane tune.
- **Why no physics engine.** One rigid body in a static world: a hand-written
  integrator at 1 kHz costs ~1 µs a step and keeps every force explicit. BVH
  queries handle the world, including heavy scan meshes.
- **Betaflight is GPL-3.** Formulas are re-derived from public documentation;
  no code is copied. Simulator EULAs (Velocidrone) forbid decompiling — not used.

## References

Mahony, Kumar & Corke, *Multirotor Aerial Vehicles*, IEEE RAM 19(3), 2012 ·
Faessler, Franchi & Scaramuzza, *Differential Flatness of Quadrotor Dynamics
Subject to Rotor Drag…*, RA-L 3(2), 2018 · Bangura & Mahony, *Nonlinear Dynamic
Modeling for High Performance Control of a Quadrotor*, ACRA 2012 · Cheeseman &
Bennett, *The Effect of the Ground on a Helicopter Rotor in Forward Flight*, ARC
R&M 3021, 1955 · Förster, *System Identification of the Crazyflie 2.0 Nano
Quadrocopter*, ETH 2015 · Panerati et al., gym-pybullet-drones, IROS 2021 ·
Song et al., *Flightmare*, CoRL 2020.
