# Pascal host API readiness — FPV

Register of every FPV feature that cannot be built on Pascal's published plugin
API alone. Same rules as `../environment/HOST-API-READINESS.md`: the plugin must
not ship on untracked host patches, timing workarounds, internal imports, or
unchecked casts.

Phase 0 runs outside Pascal (lab `/sandbox`). Phase 1 flies inside the real
editor in the lab's `/pascal` route, where the lab is the host app: it mounts
`PascalFlight` through the Editor's public `viewerSceneSlot` prop. The gaps
below are what a *plugin* (installed into someone else's host) still lacks,
and the workarounds the lab host currently relies on. Observed in the local
`pascalorg/editor` checkout on 2026-09-25.

## Status vocabulary

- **Blocked** — the feature must remain disabled in the shipped plugin.
- **Host change required** — a Pascal Editor change is identified but not released.
- **Accepted workaround** — a temporary workaround has an explicit owner and removal version.
- **Resolved** — released, peer version bumped, acceptance checks pass on installed packages.

## Open gaps

### FPV-HOST-001 — No play-session API: camera ownership, input capture, exit

| Field | Value |
|---|---|
| Status | **Accepted workaround (lab host only) — open for plugin distribution** |
| Plugin evidence | `src/pascal/pascal-flight.tsx` (`prepareHost`, `starvePointer`, `immerse`), `src/runtime/flight-loop.ts` (`useFlightKeys` exclusive mode) |
| Host evidence | `packages/core/src/registry/types.ts:975` (`Plugin` = `nodes` + `inspectorExtensions` only); `packages/editor/src/components/editor/custom-camera-controls.tsx:1304` (orbit controls stand down only for `useEditor.isFirstPersonMode`) |
| Prior art | plugin-boots `src/game/session.ts` `enterGame()` — forces view/camera modes through `as unknown as` casts on `useEditor` / `useViewer` |

Flying needs the perspective camera, pointer/keyboard capture (editor shortcuts
off), fullscreen, and a clean exit that restores the editor. Boots does this with
unchecked casts, which this register does not accept. Boots never disables
`CustomCameraControls` (it does not set `isFirstPersonMode`): it writes the
camera later in the frame than the controls and starves them of input — the
approach FPV reuses below.

What the lab does today, all through typed store actions or plain DOM:
the flight's `useFrame` runs at priority 0, after camera-controls (−1) and
before post-processing (1), so the orbit controls never win; pointer and key
events are stopped in the capture phase; `setViewMode('3d')`,
`setCameraMode('perspective')`, `setLevelMode('stacked')`, `setWallMode('up')`
are applied and undone on landing. "Fake fullscreen" pins R3F's wrapper and
raises / un-clips every ancestor, because the editor nests the viewer in
`isolation: isolate` and a rounded-corner `clip-path` (which clips fixed
descendants) — fragile against editor layout changes.

Proposed host change: a typed play-session contribution shared by boots and FPV
(enter/exit hooks, camera ownership flag honoured by `CustomCameraControls`,
input capture scope, an immersive viewer mode that hides editor chrome).

### FPV-HOST-002 — Frame rate is capped at 50 fps

| Field | Value |
|---|---|
| Status | **Accepted workaround — interleaved frames, relies on the limiter's 20 ms grid** |
| Plugin evidence | `src/pascal/frame-booster.tsx` |
| Host evidence | `packages/viewer/src/components/viewer/index.tsx` (`maxFps` prop, default 50, `<FrameLimiter>`); `packages/editor/src/components/editor/index.tsx` renders `<Viewer>` without forwarding `maxFps`, so no host or plugin can raise it |
| Prior art | plugin-boots `src/game/game-root.tsx` `FrameBooster` — pauses the limiter via `renderPaused` and drives `advance()` from its own rAF |

FPV at 50 fps judders against 120/144 Hz displays and adds up to 20 ms of
latency. The first workaround (boots' approach) paused the limiter through
`renderPaused` and drove `advance` itself — but plugins read `renderPaused`
as "the scene is frozen", and the Environment's birds, water, weather and
lighthouse stood still for the whole flight. The FrameBooster now leaves the
limiter running and fills in the refreshes it skips, one `advance` per
display frame, with timestamps kept below the limiter's next 20 ms step so
R3F time stays monotonic. Resolved by the Editor forwarding `maxFps` (or a
viewer store setting a plugin may raise for the length of a session).

### FPV-HOST-003 — No exported collision world, and scans are excluded

| Field | Value |
|---|---|
| Status | **Accepted workaround — FPV builds its own BVH from `sceneRegistry`** |
| Host evidence | `packages/editor/src/components/editor/first-person/build-collider-world.ts` — `COLLIDER_NODE_CATEGORIES = {'structure', 'furnish'}`; not exported from `@pascal-app/editor` |
| Plugin evidence | `src/pascal/scene-world.ts` (`SOLID_KINDS`, `solidRoots`, `buildSceneWorld`) |

`scan` nodes are category `site`, so the host collider skips them. FPV can build
its own BVH from `sceneRegistry` objects (as boots does in a worker), but a host
export that takes a category filter would avoid two BVHs of the same building.

### FPV-HOST-007 — No way to enumerate plugin scenery for collision

| Field | Value |
|---|---|
| Status | **Accepted workaround — name-based coupling** |
| Plugin evidence | `src/pascal/scene-world.ts` (`SCENERY_ROOTS`, `PASS_THROUGH`, `sceneryMeshes`) |
| Host evidence | `packages/viewer/src/components/viewer/viewer-presentations.tsx` (presentations render free subtrees, not scene nodes) |

The Environment plugin draws its surroundings (exterior terrain replacing the
site ground, neighbour houses, street trees, fences, cars, roads) as a viewer
presentation, invisible to `sceneRegistry`. Without them in the flight world
the drone flew through every neighbour house and took off under the raised
ground. The flight finds them by the root's object name
(`environment-surroundings-root`) and filters pass-through parts (water,
grass, birds, impostors, light pools, canopies) by object / material name.
Needs a host convention for presentations to tag their meshes as solid /
pass-through (e.g. a `userData.collision` role), so any plugin's scenery
collides without the FPV plugin knowing its names.

### FPV-HOST-006 — Door open / close helper not exported

| Field | Value |
|---|---|
| Status | **Accepted workaround — duplicated constants** |
| Plugin evidence | `src/pascal/doors.ts` (`SWING_OPEN`, `TOGGLE_MS`, `displayed`) |
| Host evidence | `packages/editor/src/lib/door-interaction.ts` (`toggleDoorOpenState`, `DOOR_SWING_OPEN_ANGLE`, `DOOR_TOGGLE_ANIMATION_MS` — not in the package exports) |

Opening doors in flight uses only public core API (`useInteractive`
`startDoorAnimation` with `persist: false`, `isOperationDoorType`), but the
walkthrough's toggle rules, swing angle and duration live in the editor's
private `door-interaction.ts`, so the plugin duplicates them. Exporting those
three from `@pascal-app/editor` (or moving them to core) removes the copy.

### FPV-HOST-005 — No hook into the viewer's post-processing

| Field | Value |
|---|---|
| Status | **Open — FPV lens unavailable in Pascal** |
| Plugin evidence | `src/camera/fisheye-pass.tsx` (WebGL only) |

The FPV lens (fisheye + edge speed blur) owns the frame as a priority-1 pass.
The Pascal viewer renders through its own WebGPU / TSL post-processing at the
same priority, and exposes no slot to append a pass. Needs a TSL port of the
lens and a host hook to add a final pass.

### FPV-HOST-004 — No flight quality profile

| Field | Value |
|---|---|
| Status | **Open — phase 1** |
| Host evidence | `packages/viewer/src/components/viewer/index.tsx` `disablePostFx` is a host prop, not runtime-switchable by a plugin |

SSGI / denoise cost frame time that FPV needs for rate. A plugin-requestable
"performance" profile while flying is needed to hold 120 fps on laptops.
