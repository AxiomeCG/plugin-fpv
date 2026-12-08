# Pascal Drones (`@pascal-app/plugin-fpv`)

Fly **FPV** (Tiny Whoop 65 mm, 3" Cinewhoop, 5" Freestyle) and **Cinematic** (DJI Mini 4 Pro) drones through Pascal buildings, LiDAR scans, and digital twins — on desktop (radio or keyboard) and mobile (multi-touch virtual joysticks).

## Features

| Part | Where | State |
|---|---|---|
| Flight core (pure TS, 1 kHz) | `src/flight/` | FPV rate PID + feed-forward, airmode mixer, Betaflight / **Actual** (+ freestyle & indoor presets) / KISS rates, first-order motors, rotor + body drag, ground effect, prop inflow loss, multi-sphere impulse collisions, crash detection, angle mode; **Cinematic GPS mode** (Cine / Normal / Sport envelopes, position & altitude hold, omnidirectional obstacle sensing & braking, auto takeoff/land, Return to Home, gimbal slew) |
| Input | `src/input/` | Gamepad API polling, radio calibration wizard (any axis order) + Liftoff-style Fine-tune, keyboard fallback (including spring hover + `Q`/`Z` gimbal pitch), **multi-touch virtual sticks** (`TouchSticks`, Mode 2 / Mode 1, FPV held-or-centered throttle, **Thumb & 2-finger Pinch grip** with jump-free 2↔1 handoff) |
| Collision world | `src/collision/` | `three-mesh-bvh` sphere & ray queries with per-frame broad phase; breakable glass panes restored on reset / landing |
| Cameras & 3D Models | `src/camera/`, `src/fx/` | FPV camera + WebGL barrel fisheye & speed blur; **3-axis stabilized cinematic camera** (`CinematicCamera` with pole-safe heading continuity, `Follow` & banked `FPV` gimbal modes, `1×/2×/3×` optical-focal zoom, rectilinear lens); procedural FPV frames + **articulated 3D DJI Mini 4 Pro** (`GLTFLoader` URDF assembly with live 3-axis gimbal stabilization, True Vertical 9:16 rotation, spinning props & blur discs, Strict-Mode-safe procedural fallback) |
| Dual HUDs & Mobile | `src/hud/` | `<DroneHud>` dispatches `<FpvHud>` (Liftoff-layout tapes, horizon, compass) for FPV and `<CinematicHud>` (DJI Fly-inspired C/N/S pill, obstacle proximity arcs, interactive gimbal pitch slider, 9:16 vertical guide, rule-of-thirds grid, home radar, RTH & Takeoff/Land rail) for Cinematic; **NDS / Duo portrait `<ControllerDeck>`** (`54dvh` viewfinder + `46dvh` hardware radio chassis with authentic **FPV CNC Hall Gimbals** vs **DJI RC-2 Joysticks**, shoulder switches, horizontal gimbal thumbwheel, Thumb/Pinch toggle), landscape `<TouchControls>` overlay, and **`useFullscreen`** (native Fullscreen API + `100dvh` iOS Safari CSS immersive fallback) |
| Lab | `lab/` → `/sandbox` | Upgraded architectural & outdoor maps with per-map sky, PMREM IBL, ACES Filmic tone mapping, shadows, and procedural PBR materials: Training hall (whoop), Bando field (5"), 12-gate Race circuit (5"), **Courtyard estate (DJI Mini 4 Pro)**; dedicated FPV vs Cinematic settings panel (including Mobile Layout & Stick Grip), mobile slide-over drawer, telemetry graph |
| Pascal adapter | `src/pascal/` (`@pascal-app/plugin-fpv/pascal`) | `<PascalFlight />` inside the editor viewer canvas: collision world from `sceneRegistry`, interactive doors (`E` or tap), breakable glazing, exclusive keys & touch-safe pointer starvation, Esc to land and restore editor |
| Pascal lab | `lab/` → `/pascal` | Real Pascal editor with Starter House (Whoop), House in its street (Cinewhoop), **Architectural aerial (DJI Mini 4 Pro)**, and featured community projects |

## Run

```bash
bun install && (cd lab && bun install)
bun test                 # flight + cinematic + actual rates + touch + collision
bun run check-types      # TypeScript check for plugin core
bun run dev:lab          # http://127.0.0.1:3012  (demo hub, /sandbox, /pascal)
```

### Controls

- **FPV:** `W`/`S` throttle · `A`/`D` yaw · arrows pitch/roll · `M` Level / Acro · `T` turtle (flip over) · `Space` arm (switch mode) · `V` FPV / 3rd person · `R` reset · `E` door.
- **Cinematic (DJI Mini 4 Pro):** `Space` auto takeoff / land · `W`/`S` climb / descend · `A`/`D` yaw · arrows horizontal flight (release to hover & brake) · `Q`/`Z` or mouse wheel gimbal pitch · `C` toggle 0° / −90° · `H` Return to Home · `M` cycle Cine / Normal / Sport · `V` Camera / 3rd person · `R` reset.
- **Radio & Mobile:** USB joystick radios, keyboard, and on-screen dual virtual joysticks are all live — whichever was touched last flies.

## Model notes

- **Frames.** World is Pascal's (metres, Y-up). Body frame is three.js-native: `+x` right, `+y` thrust, `−z` nose. The DJI Mini 4 Pro URDF meshes (`+X` forward, `+Y` left, `+Z` up) are mounted through an exact orthogonal basis transform inside `DroneModel`.
- **Tuning is derived, not guessed.** `autoGains()` linearises each axis around hover as an integrator behind the motor lag and solves for a damping ratio, so a 26 g whoop, a 249 g Mini 4 Pro, and a 650 g five-inch all start with a sane tune.
- **Why no physics engine.** One rigid body in a static world: a hand-written integrator at 1 kHz costs ~1 µs a step and keeps every force explicit. BVH queries handle the world, including heavy scan meshes.
- **Betaflight is GPL-3.** Formulas are re-derived from public documentation; no code is copied.

## References

Mahony, Kumar & Corke, *Multirotor Aerial Vehicles*, IEEE RAM 19(3), 2012 ·
Faessler, Franchi & Scaramuzza, *Differential Flatness of Quadrotor Dynamics Subject to Rotor Drag…*, RA-L 3(2), 2018 ·
Bangura & Mahony, *Nonlinear Dynamic Modeling for High Performance Control of a Quadrotor*, ACRA 2012 ·
Cheeseman & Bennett, *The Effect of the Ground on a Helicopter Rotor in Forward Flight*, ARC R&M 3021, 1955 ·
Förster, *System Identification of the Crazyflie 2.0 Nano Quadrocopter*, ETH 2015 ·
Panerati et al., gym-pybullet-drones, IROS 2021 ·
Song et al., *Flightmare*, CoRL 2020.
