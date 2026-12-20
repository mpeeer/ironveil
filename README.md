# IRONVEIL — Tactical Milsim (Operation Build 0.3)

A lightweight, single-player 3D tactical military sandbox for the browser, inspired by Arma 3 and built with a stylized low-poly look. Everything in the world is generated in code: terrain, cover, structures, soldiers, vehicles and sound. There are no external 3D models or audio files.

This build adds **drivable vehicles (including a helicopter)**, **five weapon classes and grenades**, **first/third-person cameras**, a **day/night cycle with weather**, **three selectable operations**, and **main menu / settings / controls / inventory screens**.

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
- **Hostile AI (6 soldiers)** and **Bravo squad (3 soldiers)** with cover, suppression of sight, radio call-outs, bursts, follow / hold / move / engage orders (the Move order now uses your map waypoint when one is set).
- **Tactical map (`Tab` local / `M` overview):** overhead map with relief, grid references, objective route, player, squad, last-known hostiles, vehicles, waypoint, and a mouse-moved cursor. `-`/`+` or the wheel zooms. Left mouse places a waypoint at the cursor; the waypoint appears as a cyan marker in the world and on the map. The simulation pauses while the map is open.
- **Inventory (`I`):** lists all five weapon slots with magazine and reserve ammo, plus grenades, medkits, health and current vehicle. Keys `1`–`5` switch weapons while it is open.
- **Operations:** choose from three missions in **Operations** on the main menu:
  1. **Valley Relay** — reach the station, start the generator, bring the relay online, exfiltrate.
  2. **Station Assault** — reach the station, eliminate at least 4 hostiles, exfiltrate.
  3. **Supply Denial** — reach the supply area, destroy both fuel barrels and the supply crate, exfiltrate.
- **Main menu and pause menu:** Deploy, Operations, Settings, Controls. Pause has Resume, Restart, Settings and Main Menu. Every listed button performs its action.
- **Settings** (saved in `localStorage`): mouse sensitivity, field of view, invert Y, master volume, sun shadows on/off, render scale 0.5–1.0. Changes apply immediately.
- **Day/night cycle and weather:** a full 24-hour day lasts 24 real minutes (`DAY_SECONDS` in `main.ts`). Sun position, sky colours, fog, light intensity and exposure blend through sunrise, day, sunset and night. Stars fade in at night. Weather cycles between clear, hazy and overcast, changing fog density and light.
- **HUD:** objective tracker, compass, threat banner, health, stamina, medkits, grenades, squad count, weapon or turret panel with slot row, vehicle panel with speed and hull bar, vehicle enter prompt, interaction prompt, hit marker and damage flash.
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
├── ui/
│   ├── HUD.ts               # HUD and menu screens: main menu, operations, settings, controls, pause, reports
│   ├── TacticalMap.ts       # Canvas overhead map with zoom, cursor, waypoint and vehicle markers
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
6. AI updates and events are processed; grenades and projectiles step; impacts apply damage, explosions, vehicle destruction and ejection.
7. Interaction → `MissionManager.update(player, dt, kills)` → objective marker, HUD snapshot → `Renderer.render()`.

## Balance and next steps

- Tuning lives in: `WEAPON_SPECS` (`combat/Weapons.ts`), `VEHICLE_SPECS` and `SPAWNS` (`vehicles/Vehicles.ts`), enemy/squad spawns and sight ranges (`ai/EnemyAI.ts`, `ai/SquadAI.ts`), and `OPERATIONS` / `DAY_SECONDS` (`main.ts`).
- **Next ideas:** AI using vehicles, a larger island with villages and rivers, a scenario editor, baked navmesh, and refined vehicle physics.

## Design documents (open-world expansion)

The expansion design lives in `docs/`:

- [01 Architecture and data schemas](docs/01-architecture-and-schemas.md) — regions, sectors, simulation tiers, streaming, content files, save format, performance budgets.
- [02 Core gameplay loops](docs/02-gameplay-loops.md) — recon to strike, FOB building, convoys, contracts, campaign director, loyalty.
- [03 Tactical combat rules](docs/03-combat-rules.md) — wounds and triage, suppression, comms, encumbrance, squad orders, cover and flank AI, off-screen battle model.
- [04 MVP vertical slice plan](docs/04-mvp-vertical-slice.md) — the smallest build that proves the system, with milestones and checks.

## Legacy prototype

The previous JavaScript prototype is archived in `legacy/` for reference. It is not part of the TypeScript build and is not loaded by `index.html`.
