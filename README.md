# IRONVEIL — Tactical Milsim (Tactical Rework Build 0.6)

A lightweight, single-player 3D tactical military sandbox for the browser, inspired by Arma 3 and built with a stylized faceted low-poly look. Terrain, structures, cover, vehicles, aircraft and sound are generated in code; weapons, trees, rocks, ground cover and field props come from CC0 low-poly asset packs (see **Assets and credits**).

This build is a **tactical rework**: **zero-HUD play** (just the weapon viewmodel, a damage vignette and a sniper optic), **CC0 asset weapons, flora and props** for a rebuilt dusk valley, and **fireteam AI** that fights with **bounding overwatch, flanking bounds and base-of-fire suppression**. It keeps the combined-arms roster from build 0.5: close air support (Viper 1), five weapon classes and grenades, first/third-person cameras, drivable vehicles (including a tank and helicopter), a day/night cycle with weather, five operations, and main menu / settings / controls / inventory screens.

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

The `gh-pages` branch holds the built site at its root, and each deploy commit names the `main` commit it was built from.

Debug mode: add `?debug=1` to the URL. It skips pointer lock, starts the operation immediately, and exposes the game instance as `window.__IRONVEIL__`.

## What is playable now

- **Island valley and station:** procedural low-poly terrain reworked for a late-afternoon dusk, relay station K-7, helipad, containers and cover, guard towers with searchlights wired to the generator, camouflage nets over the supply point and briefing table, broken dry-stone field walls, farm strips with wheat, telegraph poles with wires, road shoulder and tyre ruts, checkpoint props, CC0 pine and dead trees, rocks, grass, shrubs, stumps and logs, asset crates, barrels, sandbags, generator, terminal, lamps and signs (every barrel and crate is destructible), and a supply cache.
- **Weapons (keys `1`–`5`):** MK18 carbine, MP5 submachine gun, M249 light machine gun, M40 marksman rifle (scoped), and M9 sidearm. Each uses a CC0 Quaternius low-poly mesh with gloved hands and sleeves, and has its own magazine, reload time, fire rate, recoil, spread, ADS zoom and reload/raise/recoil animation. Aiming down sights brings the weapon up centred over its top rail, with the eye just above it so the front sight points at the centre of the screen; the M40 shows a round scope view with a fine crosshair. `B` changes fire mode, `R` reloads.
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
- **Hostile AI (10 soldiers in two fireteams)** and **Bravo squad (3 soldiers)** with cover, radio call-outs and bursts. Hostiles carry the asset carbine and fight with **bounding overwatch**: the element that spots the contact becomes the base of fire (takes cover and suppresses, with longer bursts and lower accuracy), while the other element bounds in pairs to flank cover off the contact's shoulder. Bounds zig-zag to alternate sides and close the range; roles swap when a bound is set or its timer runs out. Freshly alerted troops relay the contact one hop to their neighbours, and when sight is lost the teams keep pressing the last known position before searching and standing down. Bravo's **engage** order runs the same idea on a smaller scale: one member is the base of fire while the others bound to flank cover, and the base role rotates. Follow / hold / move / engage orders are issued with `Q` (the Move order uses your map waypoint when one is set). The road convoy (armed LTV and truck) patrols the valley road north of the staging camp. Alerted lookouts have a 46 m sight range, shorter than the distance from the garrison to the insertion point, so a firefight in the valley does not become crossfire on the staging area.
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
- **Zero-HUD play:** in the field the screen shows only the weapon viewmodel. The objective tracker, compass, threat banner, health, stamina, medkits, grenades, squad count, weapon and vehicle panels, prompts, hit marker, toasts and crosshair are hidden. A red damage vignette pulses at the screen edges when hit, with a stronger pulse below 34% health, and the sniper optic appears only at full aim. Main menu, pause, settings, controls, operations, tactical map, inventory, command menu and after-action reports still work.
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

## Assets and credits

All third-party models are CC0 (public domain) and stored under `public/assets/models/`:

| Pack | Author | Used for | Link |
| --- | --- | --- | --- |
| Ultimate Gun Pack | Quaternius | Five first-person weapons and the carbine carried by soldiers | [OpenGameArt](https://opengameart.org/content/low-poly-guns-pack) |
| Ultimate Nature Pack | Quaternius | Pine and dead trees, rocks, bushes, grass, wheat, stumps and logs | [OpenGameArt](https://opengameart.org/content/low-poly-nature-pack-1) |
| Low-poly Squad Kit 1.0 | Toolbench | Sandbags, crates, barrels, generator, terminal, lamps, signs, fences, pipes, chest, table, chair, tree, rock | [Toolbench](https://toolbenchdev.com/gamedev/cc0-game-assets/low-poly-squad-kit) |

`scripts/convert-assets.py` bakes the gun and flora OBJ sources into `guns.json` and `flora.json` (vertex-coloured, flat shaded); squad-kit GLBs load through `GLTFLoader` and are recoloured at load. See [public/assets/models/LICENSES.md](public/assets/models/LICENSES.md) for the full licence notes.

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
├── assets/
│   └── AssetLibrary.ts      # Loads baked gun/flora JSON and squad-kit GLBs; shared gun, flora and prop factories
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
│   ├── EnemyAI.ts           # Hostile state machine, fireteam bounding overwatch, suppression, radio, soldier models
│   └── SquadAI.ts           # Bravo behaviour for follow / hold / move / engage (base of fire + flanking bounds)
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
