# IRONVEIL — Tactical Milsim (Combined Arms Build 0.5)

A lightweight, single-player 3D tactical military sandbox for the browser, inspired by Arma 3 and built with a stylized faceted low-poly look. Everything in the world is generated in code: terrain, cover, structures, soldiers, vehicles, aircraft and sound. There are no external 3D models or audio files.

This build adds **close air support (Viper 1)**, a **faceted flat-shaded low-poly art pass** (per-face terrain colours, drifting clouds, distant ridge silhouettes, 150 trees, 66 rocks, grass and shrubs), **a wider 10-soldier garrison**, **five operations**, and the combined-arms roster: **five weapon classes and grenades**, **first/third-person cameras**, **drivable vehicles (including a tank and helicopter)**, a **day/night cycle with weather**, and **main menu / settings / controls / inventory screens**.

## Run it

```bash
npm install
npm run dev
```

Open the printed local URL (default `http://localhost:5173`) in a desktop browser. For a production build:

```bash
npm run build
npm run preview
```

Checks:

```bash
npm run typecheck
npm run build
```

Deploy to GitHub Pages (builds `main` and pushes the site to `gh-pages`):

```bash
bash scripts/deploy-pages.sh
```

The `gh-pages` branch is branched from `main`, so every deploy follows the `main` history.

Debug mode: add `?debug=1` to the URL. It skips pointer lock, starts the operation immediately, and exposes the game instance as `window.__IRONVEIL__`.

## What is playable now

- **Island valley and station:** procedural low-poly terrain, relay station K-7, helipad, containers, cover, trees, rocks, road, destructible crates and barrels, and a supply cache.
- **Weapons (keys `1`–`5`):** MK18 carbine, MP5 submachine gun, M249 light machine gun, M40 marksman rifle (scoped), and M9 sidearm. Each has its own low-poly view model, magazine, reload time, fire rate, recoil, spread, ADS zoom and reload/raise/recoil animation. `B` changes fire mode, `R` reloads.
- **Grenades (`G`):** thrown fragmentation grenades bounce on terrain, explode after a short fuse and hurt everyone and every vehicle in the blast radius. Carry 4; the supply cache refills them.
- **Ballistics:** simulated projectiles with gravity drop, swept raycasts, surface effects, thin-cover penetration, destructible props, barrel chain reactions and explosions. Vehicle hulls can be shot and destroyed.
- **Cameras (`V`):** first-person and third-person on foot (with a visible low-poly operator body). Aiming down sights always uses the sights. Vehicles use a chase camera.
- **Vehicles (`F` enter / exit, `Q` switch seat):**
  - M1151 light tactical vehicle and M1126 APC, both with a gunner seat on an M2 .50 cal turret.
  - M35 cargo truck.
  - M1 main battle tank with a 120 mm cannon in the gunner seat (explosive shells, slow reload).
  - UH-1V utility helicopter: `W`/`S` forward and back, `A`/`D` yaw, `Space` climb, `C` or `Ctrl` descend. Land before exiting. Hard landings and collisions damage the hull.
  - Every vehicle has health, terrain-following or flight tilt, engine or rotor audio, grayscale-on-destruction wrecks, dust trails, and markers on the tactical map.
- **Close air support (`T`):** two Viper 1 A-10 gun runs per operation. Open the tactical map, move the cursor to a hostile, convoy or strongpoint, and press `T`. A jet makes a fixed strafing pass with cannon tracers, explosions, area damage and audio. Target range is 22–165 m, a 36 s rearm cooldown starts when the run is tasked (about 31 s between sorties), and targets within 22 m of you are rejected. When the cursor is on or beside a hostile vehicle, the run tracks it; hull damage is limited to hostile vehicles. Outside the map, `T` re-tasks the current waypoint. The map side panel shows sorties, cooldown and run status; narrow screens show a compact CAS strip instead.
- **Hostile AI (10 soldiers)** and **Bravo squad (3 soldiers)** with cover, suppression of sight, radio call-outs, bursts, follow / hold / move / engage orders (the Move order uses your map waypoint when one is set). The road convoy (armed LTV and truck) patrols the valley road north of the staging camp. Alerted lookouts have a 46 m sight range, shorter than the distance from the garrison to the insertion point, so a firefight in the valley does not become crossfire on the staging area.
- **Tactical map (`Tab` local / `M` overview):** overhead map with relief, grid references, objective route, player, squad, last-known hostiles, vehicles, waypoint, cursor, close-air-support tasking and a force-status side panel. `-`/`+` or the wheel zooms. Left mouse places a waypoint; `T` tasks air support at the cursor. The simulation pauses while the map is open.
- **Inventory (`I`):** lists all five weapon slots with magazine and reserve ammo, plus grenades, medkits, health and current vehicle. Keys `1`–`5` switch weapons while it is open.
- **Operations:** choose from five missions in **Operations** on the main menu:
  1. **Valley Relay** — reach the station, start the generator, bring the relay online, exfiltrate.
  2. **Thunder Run** — seize the road checkpoint, destroy the hostile convoy, break the K-7 garrison (7 hostiles), exfiltrate. Built to show off air support, armour and Bravo squad together.
  3. **Station Assault** — reach the station, eliminate at least 4 hostiles, exfiltrate.
  4. **Supply Denial** — reach the supply area, destroy both fuel barrels and the supply crate, exfiltrate.
  5. **Convoy Strike** — reach the road bend, destroy the armed LTV and cargo truck, exfiltrate.
- **Main menu and pause menu:** Deploy, Operations, Settings, Controls. Pause has Resume, Restart, Settings and Main Menu. Every listed button performs its action.
- **Settings** (saved in `localStorage`): mouse sensitivity, field of view, invert Y, master volume, sun shadows on/off, render scale 0.5–1.0. Changes apply immediately.
- **Day/night cycle and weather:** a full 24-hour day lasts 24 real minutes (`DAY_SECONDS` in `main.ts`). Sun position, sky colours, fog, light intensity and exposure blend through sunrise, day, sunset and night. Stars fade in at night. Weather cycles between clear, hazy and overcast, changing fog density and light.
- **HUD:** objective tracker, compass, threat banner, health, stamina, medkits, grenades, squad count, weapon or turret panel with slot row, vehicle panel with speed and hull bar, vehicle enter prompt, interaction prompt, hit marker, damage flash, and a live low-poly render readout (triangles and FPS).
- **Audio:** synthesized footsteps, gunfire, turret and cannon fire, reloads, impacts, explosions, radio cues, wind, engine and rotor loops, panned world gunfire.

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` | Move. In ground vehicles: throttle, brake/reverse, steer. In the helicopter: `W`/`S` forward/back, `A`/`D` yaw |
| `Mouse` | Look and aim; moves the cursor on the tactical map |
| Left mouse | Fire / turret fire; on the map: place waypoint |
| Right mouse | Aim down sights |
| `Shift` | Sprint (uses stamina) |
| `Space` | Jump; climb in the helicopter |
| `C` (or tap `Ctrl`) | Toggle crouch; descend in the helicopter |
| `Z` | Toggle prone |
| `R` / `B` | Reload / toggle fire mode |
| `1`–`5` | Carbine, SMG, LMG, marksman rifle, sidearm |
| `G` | Throw a grenade |
| `V` | First-person / third-person camera |
| `E` (hold) | Interact with station hardware / supply cache |
| `F` | Enter or exit the nearest vehicle |
| `Q` | Squad orders on foot (then `1`–`4`); switch seat in a vehicle |
| `H` | Use a medkit |
| `Tab` / `M` | Tactical map (local zoom / overview); `-` `+` or wheel zoom |
| `T` | Air support: on the map, strafe the cursor position; outside the map, re-task the waypoint |
| `I` | Inventory |
| `Esc` | Pause, settings, main menu |

## Library stack

| Concern | Library | Why |
| --- | --- | --- |
| Rendering | [Three.js](https://threejs.org/) | WebGL scene graph, shadows, fog, camera rigs, instancing. |
| Physics / collision | [Rapier 3D (compat)](https://rapier.rs/) | Kinematic character controller and raycasts for movement, ballistics, AI sight and vehicle collisions. |
| Procedural audio | [Tone.js](https://tonejs.github.io/) | Web Audio synthesis, noise beds, spatial panners and a shared listener. |
| AI navigation | Custom grid A* | See the note below. |
| Build / types | Vite + TypeScript | Fast dev server and strict type checking. |

**Navigation note:** `three-pathfinding` is still installed, but the runtime does not use polygon navmesh zones. `NavMeshRuntime` builds a coarse walkable grid from downward physics rays at startup (about 1.6 m cells), caches cover points, and runs A* with string-pulling.

**Simplifications:** vehicles use kinematic driving and arcade helicopter flight (no wheel suspension or Rapier rigid bodies). AI soldiers fight on foot; they do not crew vehicles. Vehicle enter and exit is instant (no body animation). The island is the playable valley from the earlier build, not a full archipelago. There is no scenario editor or multiplayer yet.

## Architecture and communication

```
src/
├── main.ts                  # Game loop, state machine, player controller, operations, orchestration
├── core/
│   ├── Renderer.ts          # Scene, day/night sky, stars, lights, camera rigs, quality, view-model attachment
│   ├── Physics.ts           # Rapier wrapper: colliders, character controller, raycasts, query refresh
│   ├── Input.ts             # Keyboard / mouse / wheel / pointer lock, one-shot frame snapshot
│   └── Audio.ts             # Tone.js graph: wind, footsteps, gunfire, explosions, engine and rotor loops
├── world/
│   ├── Environment.ts       # Terrain, station, helipad, cover, props, interactables, objective and waypoint markers
│   └── MissionManager.ts    # Objective chain (move / interact / eliminate / destroy), win/fail snapshots
├── combat/
│   ├── Weapons.ts           # Five weapon classes, magazines, reload, fire modes, recoil, spread, ADS, view models
│   ├── Ballistics.ts        # Projectiles, gravity, penetration, impacts, explosions, grenades, dust, tracers
│   └── HealthSystem.ts      # Health, injury state, medkits, resupply
├── ai/
│   ├── Perception.ts        # Nav grid + A*, cover search, sight cones and hearing
│   ├── EnemyAI.ts           # Hostile state machine, cover, bursts, radio, soldier models
│   └── SquadAI.ts           # Bravo behaviour for follow / hold / move / engage orders
├── vehicles/
│   └── Vehicles.ts          # LTV, truck, APC, tank, helicopter: models, driving/flight, seats, turrets, damage
├── support/
│   └── AirSupport.ts        # Viper 1 close air support: sortie limits, attack run, jet model, events
├── ui/
│   ├── HUD.ts               # HUD and menu screens: main menu, operations, settings, controls, pause, reports
│   ├── TacticalMap.ts       # Canvas overhead map with zoom, cursor, waypoint, CAS target and vehicles
│   ├── CommandMenu.ts       # Squad order panel and roster
│   └── Inventory.ts         # Loadout overlay
├── types/
│   └── index.ts             # Shared interfaces, Team enum, settings, snapshots
└── style.css                # Full UI styling and responsive rules
```

**Dependency direction:** `main.ts` constructs and owns every system. `Physics`, `Renderer`, `Audio` and `Input` know nothing about gameplay. `Environment` asks `Physics` for colliders and exposes props, interactables, the height function and markers. `Weapons` emits shot requests; `Ballistics` knows only `Physics`, `Environment` and hit targets. `EnemyAI` and `SquadAI` emit events; they never touch health, audio or the DOM. `VehicleSystem` takes input and returns state, shots and damage results; `main.ts` resolves explosions and HUD. UI classes only render snapshots.

**One playing frame:**

1. `Input.consumeFrame()` returns movement axes, one-shot presses (map, inventory, vehicle, perspective, grenade, seats, zoom, weapon slots), wheel delta, look delta and fire/reload/aim flags.
2. Map, inventory and command overlays consume input first; the map and inventory pause the simulation.
3. World clock and weather advance; `Renderer.setTimeOfDay()` updates sky, sun, fog and stars.
4. On foot: `PlayerController.prepareMovement()` → `Physics.step()` → `finishMovement()` (first-person) or the third-person camera, then `WeaponSystem.update()` → shots, recoil, reload. In a vehicle: `VehicleSystem.update()` → chase camera → turret fire → dust and engine audio.
5. Player movement and gunfire emit sound stimuli to the AI managers.
6. AI updates and events are processed; close air support steps and resolves gun-run impacts; grenades and projectiles step; impacts apply damage, explosions, vehicle destruction and ejection.
7. Interaction → `MissionManager.update(player, dt, kills)` → objective marker, HUD snapshot → `Renderer.update(dt)` → `Renderer.render()` → low-poly render stats.

## Balance and next steps

- Tuning lives in: `WEAPON_SPECS` (`combat/Weapons.ts`), `VEHICLE_SPECS` and `SPAWNS` (`vehicles/Vehicles.ts`), enemy/squad spawns and sight ranges (`ai/EnemyAI.ts`, `ai/SquadAI.ts`), and `OPERATIONS` / `DAY_SECONDS` (`main.ts`).
- **Next ideas:** AI using vehicles, a larger island with villages and rivers, a scenario editor, baked navmesh, refined vehicle physics and more close-air-support airframes (napalm, smoke, medevac).

## Design documents (open-world expansion)

The expansion design lives in `docs/`:

- [01 Architecture and data schemas](docs/01-architecture-and-schemas.md) — regions, sectors, simulation tiers, streaming, content files, save format, performance budgets.
- [02 Core gameplay loops](docs/02-gameplay-loops.md) — recon to strike, FOB building, convoys, contracts, campaign director, loyalty.
- [03 Tactical combat rules](docs/03-combat-rules.md) — wounds and triage, suppression, comms, encumbrance, squad orders, cover and flank AI, off-screen battle model.
- [04 MVP vertical slice plan](docs/04-mvp-vertical-slice.md) — the smallest build that proves the system, with milestones and checks.

## Legacy prototype

The previous JavaScript prototype is archived in `legacy/` for reference. It is not part of the TypeScript build and is not loaded by `index.html`.
