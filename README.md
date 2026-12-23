# IRONVEIL — Tactical Milsim (Operation Build 0.3)

A lightweight, single-player 3D tactical military sandbox for the browser, inspired by Arma 3 and built with a stylized low-poly look. Everything in the world is generated in code: terrain, cover, structures, soldiers, vehicles and sound. There are no external 3D models or audio files.

This build adds **drivable vehicles (including a helicopter)**, **five weapon classes and grenades**, **first/third-person cameras**, a **day/night cycle with weather**, **selectable operations**, **main menu / settings / controls / inventory screens**, the **campaign foundation (milestone M0)**: content data files, three logical sectors with streaming tiers, and local save/continue, and the **supply chain (milestone M1)**: node stocks, route convoys that become live vehicles near you, a journal of convoy ambushes, and supply intel on the tactical map, and the **tactical combat rules (milestone M2)**: wounds and bleeding, timed triage, suppression, stamina and load, radio comms, and new squad orders (assault, suppress, flank, treat), the **director, intel, loyalty and contracts (milestone M3)**, the **FOB loop (milestone M4)**: survey and build a forward base with supplies, supply convoys, upkeep, enemy raids, repair and defend contracts, and the **slice polish (milestone M5)**: field journal screen, radio feed, on-screen consequence banner, ambushed-convoy reroute with a smaller heavier-escorted run, Live vs Abstract battle calibration and performance counters.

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

Debug mode: add `?debug=1` to the URL. It skips pointer lock, starts the operation immediately, and exposes the game instance as `window.__IRONVEIL__`. Debug commands: `__IRONVEIL__.simulateBattle(attacker?, defender?, options?)` compares Live and Abstract casualties and logs the result; `__IRONVEIL__.perf` shows frame and tick timers; `__IRONVEIL__.perfReset()` clears them; `__IRONVEIL__.debugState()` returns the full state summary.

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
- **Hostile AI (6 soldiers)** and **Bravo squad (3 soldiers)** with cover, suppression of sight, radio call-outs and bursts. Bravo follows your orders: follow, hold, move to marker, engage, assault, suppress, flank left/right and treat wounded. Orders pass through radio comms: voice within 25 m is instant, a squad-radio order takes 1.2 s, and out of contact (over 500 m with no base relay) orders wait in a buffer until contact returns. Assault needs 2 soldiers, ammo and a squad that is not pinned; flank needs a base of fire; treat needs a casualty. On a flank order the nearest soldier holds as base of fire and the others move on a curved path to a position 16–30 m from the target, 45° off the axis, then fight from nearby cover.
- **Tactical map (`Tab` local / `M` overview):** overhead map with relief, grid references, objective route, player, squad, last-known hostiles, vehicles, waypoint, and a mouse-moved cursor. `-`/`+` or the wheel zooms. Left mouse places a waypoint at the cursor; the waypoint appears as a cyan marker in the world and on the map. The simulation pauses while the map is open.
- **Inventory (`I`):** lists all five weapon slots with magazine and reserve ammo, plus grenades, medkits, health and current vehicle. Keys `1`–`5` switch weapons while it is open.
- **Operations:** choose from three missions in **Operations** on the main menu:
  1. **Valley Relay** — reach the station, start the generator, bring the relay online, exfiltrate.
  2. **Station Assault** — reach the station, eliminate at least 4 hostiles, exfiltrate.
  3. **Supply Denial** — reach the supply area, destroy both fuel barrels and the supply crate, exfiltrate.
- **Main menu and pause menu:** Deploy, Continue (when a save exists), Operations, Settings, Controls. Pause has Resume, Save Game, Restart, Settings and Main Menu. Every listed button performs its action.
- **Saves (M0–M5):** autosave on pause, every 60 s, on a sector border crossing and on a journal event; **SAVE GAME** in the pause menu saves at once. **Continue** on the main menu restores the player position, yaw, stance, health, stamina, medkits, grenades, wounds, all weapon slots, the waypoint, mission objectives, destroyed props, vehicle hulls and poses, generator/relay/supply state, time of day, weather, kills, sector states, the journal, supply node stocks and active convoys, intel observations, director orders, the contract board and the FOB state. Saves use a version 5 schema in `localStorage`; version 1, 2, 3 and 4 saves migrate on load. A save is about 10 KB.
- **Combat rules (M2):**
  - **Wounds and bleeding:** hits roll one of six zones (head, torso, arms, legs) and add a light, serious or critical wound. Wounds bleed (health per minute), lower accuracy, slow reloads, slow movement, block sprinting, and can block two-handed weapons. The HUD shows the bleeding rate, wound zone and a treatment bar.
  - **Triage:** `H` starts a timed medkit treatment (12 s, longer with low stamina or suppression). The medkit is used up when treatment completes; it stops the bleed, heals health and lowers the wound by one state. Serious head and torso wounds only stop bleeding; they need an aid station (a later milestone). A tourniquet rule (8 s, stops bleeding only) is in the data for squad use.
  - **Suppression:** near misses from player rounds (within 3 m of the flight path) and bursts from explosions, hits and squad fire fill a 0..1 meter that decays at 0.08 per second. At 0.3 a shooter loses some accuracy and seeks cover. At 0.6 aim, move and reload are worse. At 0.85 the soldier is pinned: hostile AI stops flanking and only hunkers down, and the player's screen edges darken. Player bullets create near-miss events in `Ballistics`.
  - **Stamina and load:** carried mass sums weapons, every round of ammunition, grenades and medkits. Load bands are light, medium, heavy and overloaded with move, stamina-drain and aim modifiers. The HUD shows the current load. Low stamina lowers accuracy and slows reloads and treatment.
  - **Comms:** the HUD shows `RADIO OK` or `NO CONTACT`. Out-of-contact orders are buffered for up to 60 s.
- **Director, intel, loyalty and contracts (M3):**
  - **Intel:** Relay Station K-7 starts at intel 15. Standing inside a sector raises Halcyon intel by 0.25 per second (0.5 per second while aiming through an optic). Unobserved sectors lose 2 intel per hour after a 12 s grace period. Bands: 20 sites, 40 convoys and enemy garrison, 60 node stock, 80 live tracking; each band change shows a toast.
  - **Contract board (`J`):** three offers at start from the four templates in `content/contracts.json`: Recon Relay Station K-7, Interdict K-7 Convoy and Resupply Valley Town. Defend Duskwatch Base unlocks when a FOB exists (M4). The panel shows each offer, its recon requirement (for example `REQUIRES RECON · INTEL 15/40`), active contract progress and the time left. Press the offer digit (1–3) or click it to accept. Offers and accepted contracts expire at the end of their window and apply the fail consequences.
  - **Recon to strike:** a contract accepted below its intel requirement stays `accepted` (recon needed). When sector intel reaches the requirement it becomes `active`, a journal entry is written, and a contract convoy is put on the road if none exists. A recon contract completes when its sector reaches the target intel.
  - **Ambush result:** destroying the active contract convoy completes Interdict K-7 Convoy. The journal shows the fuel and ammo denial with the new K-7 stock, the Cinder `reinforce` order on Relay Station K-7, the reward (fuel 40 and ammo 60 to Duskwatch Base Depot, Halcyon standing +5) and the loyalty change (`Loyalty: Duskwatch Base 68 → 71 (+3, ...)`). The tactical map signal log shows the latest entry.
  - **Director:** Cinder runs up to two active orders (`resupply`, `reinforce`, `raid_convoy`) on a 0.05 h campaign tick, from `content/campaign.json`. A destroyed Cinder convoy raises pressure at its origin sector and queues a `reinforce` order there; after 0.75 h it adds 2 troops to the garrison and spends 10 fuel and 20 ammo from the depot. Off-screen raids resolve with the abstract battle model in `CampaignDirector.ts`.
  - **Loyalty:** each sector has 0..100 loyalty with hostile, wary, friendly and loyal bands. Rules live in the `loyalty` block of `content/sectors.json`; every change is written to the journal.
- **FOB loop (M4):**
  - **Survey and build (`E` at FOB Site A, grid D3):** hold `E` at the site to plant the survey stake. This adds FOB Alpha as a Halcyon supply node, so a supply convoy leaves Duskwatch Base for the FOB every 0.35 h. Then hold `E` to build modules in order from `content/sites.json`: Helipad (30 parts, 10 fuel, 60 s), Supply cache (15 parts, 45 s), Radio mast, Armory, Aid station, Fuel tank, Barracks. The HUD prompt shows the next module, its cost and progress, and the missing supplies when the site stock is short.
  - **Effects:** an online supply cache unlocks local restock storage, the armory refills ammunition and grenades within 15 s while you stand at the FOB, the aid station treats wounds and heals 25 health every 10 s, and the helipad and radio mast are data flags in the FOB state.
  - **Upkeep:** every built online module drains 0.25 fuel and 0.1 meds per campaign hour from the FOB node stock. If the stock cannot pay, the newest modules go offline first and come back when supplies arrive. Destroyed modules (FOB health 30% or less) stay offline until repaired.
  - **Raids and repair:** Cinder raids target the FOB area with a `raid_convoy` order, or a Halcyon convoy heading to the FOB. A raid drops FOB health by 35% per hit. Hold `E` at the site and pay 15 parts over 30 s to repair it. Three hits destroy the FOB: the node is removed, modules are lost, sector loyalty drops by 8 and the journal gets `fob_lost`.
  - **Defend contract:** a Cinder raid order on the FOB area raises an offer for **Defend Duskwatch Base** (it replaces the oldest offer when the board is full). Accept it before the raid lands. If the FOB still stands after the raid, the contract completes: fuel 20 and ammo 50 to Duskwatch Base Depot, Halcyon standing +4, Duskwatch Base loyalty +5. If the FOB is destroyed, the contract fails.
- **Slice polish (M5):**
  - **Field journal (`L`):** a panel with the newest events first (day, hour, type, text), a sector summary (control, loyalty, intel), FOB health and standing. The simulation pauses while it is open.
  - **Radio feed and consequence banner:** radio messages from Halcyon HQ, Cinder net, supply net and FOB Alpha appear in a feed on the left (last 4, each for 9 s). Major results (convoy destroyed, contract active/complete/failed, sector control change, FOB raid/loss/upkeep shortage, loyalty shift) also show as a large centre banner.
  - **Hardened convoy after an ambush:** when a Cinder convoy is destroyed, route threat rises. The next Cinder fuel run switches from `route_k7_town` to `route_k7_south`, halves its cargo (20 fuel, 15 ammo), adds an APC and two escorts (6 soldiers, 3 vehicles) and shows `(Hardened)` on its label. The reroute rule lives in the `hardened` block of `content/convoys.json`.
  - **Battle calibration:** `content/campaign.json` holds `battleK` (68.56), `battleStepHours` and `battleMaxHours`. The default 12-vs-6 test gives about 3.6% total casualty difference between the Live and Abstract models (tolerance 15%). The battlefield uses the same `k` in `CampaignDirector`.
  - **Performance counters:** `window.__IRONVEIL__.perf` reports frame, simulation, render, streaming, supply, campaign and AI times plus the count of frames over the 33 ms budget.
- **Sectors and streaming (M0):** the valley is split into three logical sectors (`duskwatch:home`, `duskwatch:north_road`, `duskwatch:k7`) with control, loyalty, unrest, intel, garrison and alert. Streaming sets each sector to Live, Warm, Cold or Frozen as you move and shows a sector toast on a border crossing.
- **Supply chain and convoys (M1):** five supply nodes (Home Depot, K-7 Relay Depot, Valley Fuel Dump, Valley Town, Valley Supply Cache) produce and consume stock. A Cinder fuel run leaves K-7 for Valley Town every 25 s and a Halcyon resupply leaves the base every 50 s (times from `content/convoys.json`). Dispatch deducts the cargo from the origin; arrival adds it to the destination. A convoy near you becomes two hostile vehicles (LTV + truck) on the route. It halts while its escort fights. If you destroy the escort, the delivery is cancelled, route threat rises, the wrecks stay, and a journal entry is written (visible in the tactical map signal log).
- **Tactical map intel limits:** supply nodes appear from intel 20, enemy garrison from intel 40, stock from intel 60; hostile convoys appear from intel 40 in their sector; friendly nodes and convoys always show. The map footer shows the latest journal entry.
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
| `E` (hold) | Interact with station hardware / supply cache; survey, build and repair at FOB Site A |
| `F` | Enter or exit the nearest vehicle |
| `Q` | Squad orders on foot: `1` follow, `2` hold, `3` move, `4` engage, `5` assault, `6` suppress, `7` flank left, `8` flank right, `9` treat wounded. Switch seat in a vehicle |
| `H` | Use a medkit (starts a timed treatment when you have a wound) |
| `Tab` / `M` | Tactical map (local zoom / overview); `-` `+` or wheel zoom |
| `I` | Inventory |
| `J` | Contract board: `1`–`3` accept an offer (`J` closes) |
| `L` | Field journal: events, sector summary, standing (`L` closes) |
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
├── campaign/
│   ├── WorldGen.ts          # Content-driven world model: sectors, supply nodes, routes, FOB modules, contracts
│   ├── SectorState.ts       # Pure sector state, intel bands, tier rules
│   ├── Streaming.ts         # Live / Warm / Cold / Frozen sector tiers and visited state
│   ├── CampaignDirector.ts  # Faction orders (resupply / reinforce / raid_convoy), abstract battle model
│   ├── ContractBoard.ts     # Contract offers, recon gate, completion, rewards, consequences
│   └── Loyalty.ts           # Loyalty bands, deltas and event rules
├── intel/
│   └── IntelSystem.ts       # Recon gain from sight / optic, decay, band changes
├── logistics/
│   ├── SupplyGraph.ts       # Pure node stocks, production, dispatch, convoy tokens, arrival, denial
│   ├── ConvoySystem.ts      # Live convoy vehicles, halt on contact, cancel on escort loss
│   └── FobSystem.ts         # Pure FOB survey, module build, effects, upkeep, raid damage, repair
├── save/
│   ├── SaveSchema.ts        # Version 5 save schema, validation and migration chain
│   └── SaveStore.ts         # localStorage slot with temp-key swap and size guard
├── world/
│   ├── Environment.ts       # Terrain, station, helipad, cover, props, interactables, objective and waypoint markers
│   └── MissionManager.ts    # Objective chain (move / interact / eliminate / destroy), win/fail snapshots
├── combat/
│   ├── Weapons.ts           # Five weapon classes, magazines, reload, fire modes, recoil, spread, ADS, view models
│   ├── Ballistics.ts        # Projectiles, gravity, penetration, impacts, near misses, explosions, grenades, dust, tracers
│   ├── HealthSystem.ts      # Health, injury state, medkits, resupply
│   ├── Wounds.ts            # Six hit zones, wound states, bleeding, triage priority, treatment, modifiers (data: content/wounds.json)
│   ├── Suppression.ts       # Suppression meters, per-caliber round caps, decay, thresholds (data: content/combat.json)
│   ├── Comms.ts             # Shout / squad radio / relay ranges, order delay, out-of-contact buffer and TTL
│   ├── SquadCommands.ts     # Order set (8 orders) and validation rules
│   ├── BattleCalibration.ts # Pure Live-style battle sim and Abstract comparison (battle k calibration)
│   └── Stamina.ts           # Carried load, encumbrance bands, stamina accuracy/reload/treatment modifiers
├── ai/
│   ├── Perception.ts        # Nav grid + A*, cover search, sight cones and hearing
│   ├── EnemyAI.ts           # Hostile state machine, cover, bursts, radio, soldier models, suppression effects
│   ├── SquadAI.ts           # Bravo behaviour for all 8 orders, wounds, bleeding, treatment
│   └── TacticalAI.ts        # Cover scoring, flank plan (45° / 16–30 m), base-of-fire + flanker roles, lean-out fire
├── vehicles/
│   └── Vehicles.ts          # LTV, truck, APC, tank, helicopter: models, driving/flight, seats, turrets, damage
├── ui/
│   ├── HUD.ts               # HUD and menu screens: main menu, operations, settings, controls, pause, reports
│   ├── TacticalMap.ts       # Canvas overhead map with zoom, cursor, waypoint and vehicle markers
│   ├── CommandMenu.ts       # Squad order panel and roster
│   ├── ContractPanel.ts     # Contract board panel (offers, active, standing)
│   ├── JournalPanel.ts      # Field journal panel (events, sector summary, standing)
│   └── Inventory.ts         # Loadout overlay
├── types/
│   └── index.ts             # Shared interfaces, Team enum, settings, snapshots
└── style.css                # Full UI styling and responsive rules
```

**Dependency direction:** `main.ts` constructs and owns every system. `Physics`, `Renderer`, `Audio` and `Input` know nothing about gameplay. `Environment` asks `Physics` for colliders and exposes props, interactables, the height function and markers. `Weapons` emits shot requests; `Ballistics` knows only `Physics`, `Environment` and hit targets. `EnemyAI` and `SquadAI` emit events; they never touch health, audio or the DOM. `VehicleSystem` takes input and returns state, shots and damage results; `main.ts` resolves explosions and HUD. UI classes only render snapshots.

**One playing frame:**

1. `Input.consumeFrame()` returns movement axes, one-shot presses (map, inventory, vehicle, perspective, grenade, seats, zoom, weapon slots), wheel delta, look delta and fire/reload/aim flags.
2. Map, inventory, contract board, journal and command overlays consume input first; the map, inventory, contract board and journal pause the simulation.
3. World clock and weather advance; `Renderer.setTimeOfDay()` updates sky, sun, fog and stars.
4. On foot: `PlayerController.prepareMovement()` → `Physics.step()` → `finishMovement()` (first-person) or the third-person camera, then `WeaponSystem.update()` → shots, recoil, reload. In a vehicle: `VehicleSystem.update()` → chase camera → turret fire → dust and engine audio.
5. Player movement and gunfire emit sound stimuli to the AI managers.
6. AI updates and events are processed; grenades and projectiles step; impacts apply damage, explosions, vehicle destruction and ejection.
7. Interaction → `MissionManager.update(player, dt, kills)` → objective marker, HUD snapshot → `Renderer.render()`.

## Balance and next steps

- Tuning lives in: `WEAPON_SPECS` (`combat/Weapons.ts`), `VEHICLE_SPECS` and `SPAWNS` (`vehicles/Vehicles.ts`), enemy/squad spawns and sight ranges (`ai/EnemyAI.ts`, `ai/SquadAI.ts`), and `OPERATIONS` / `DAY_SECONDS` (`main.ts`).
- **Next ideas:** AI using vehicles, a larger island with villages and rivers, a scenario editor, baked navmesh, and refined vehicle physics.

## Content data (M0)

Tuning data lives in `content/`: `campaign.json` (seed, tier radii, autosave interval, intel rates, director settings and battle calibration k / step), `factions.json`, `resources.json` (including convoy loss rates), `sectors.json` (the 3 sectors, their initial state and loyalty rules), `sites.json` (5 supply nodes, the FOB site config and modules), `convoys.json` (routes, escort templates, dispatch interval, speed, live radius, FOB supply run, alternate route and hardened rule), `contracts.json` (4 contract templates and board limits), `wounds.json` (zone wound thresholds, bleed rates, effects, treatment times) and `combat.json` (suppression, encumbrance, comms ranges and order rules).

## Design documents (open-world expansion)

The expansion design lives in `docs/`:

- [01 Architecture and data schemas](docs/01-architecture-and-schemas.md) — regions, sectors, simulation tiers, streaming, content files, save format, performance budgets.
- [02 Core gameplay loops](docs/02-gameplay-loops.md) — recon to strike, FOB building, convoys, contracts, campaign director, loyalty.
- [03 Tactical combat rules](docs/03-combat-rules.md) — wounds and triage, suppression, comms, encumbrance, squad orders, cover and flank AI, off-screen battle model.
- [04 MVP vertical slice plan](docs/04-mvp-vertical-slice.md) — the smallest build that proves the system, with milestones and checks.

## Legacy prototype

The previous JavaScript prototype is archived in `legacy/` for reference. It is not part of the TypeScript build and is not loaded by `index.html`.
