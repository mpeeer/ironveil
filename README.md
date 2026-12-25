# IRONVEIL — Tactical Milsim (UI and Weapon Rework Build 0.7 + Campaign Layer M0–M5)

A lightweight, single-player 3D tactical military sandbox for the browser, inspired by Arma 3 and built with a stylized faceted low-poly look. Terrain, structures, cover, vehicles, aircraft and sound are generated in code; weapons, trees, rocks, ground cover and field props come from CC0 low-poly asset packs (see **Assets and credits**).

This build is a **zero-HUD tactical shooter** with a **stealth detection** layer: the main menu is a single **PLAY** button with no scenario picker, and in play the screen shows only the world, the weapon viewmodel, the sniper scope overlay, a red damage vignette and a dark edge tint under suppressive fire. Menus, overlays and pause/after-action screens run in **React 19 + Tailwind CSS v4 + shadcn/ui** with a dusk-tactical style, and the **weapon system** has new procedural first-person models, distinct handling per weapon, staged reloads, ejected casings, muzzle smoke and new per-weapon audio. The tactical rework underneath stays: CC0 flora and props for a dusk valley, and **fireteam AI** that fights with **bounding overwatch, flanking bounds and base-of-fire suppression**. Enemy sight now depends on darkness, weather, stance, foliage and powered station lights; gunshots and muzzle flashes expose the shooter. The combined-arms roster is unchanged: close air support (Viper 1), five weapon classes and grenades, first/third-person cameras, drivable vehicles (including a tank and helicopter), a day/night cycle with weather, and one operation, Valley Relay.

This build also carries the **open-world campaign layer (M0–M5)** from `docs/`: three logical sectors with streaming tiers, local save (version 5 schema with migration from v1–v4, about 10 KB per save), the supply chain with live route convoys, tactical combat rules (wounds and triage, suppression, stamina and load, radio comms, squad orders assault / suppress / flank / treat), the campaign director, intel, loyalty and the contract board (`J`), the FOB survey / build / upkeep / raid loop at FOB Site A, the field journal (`L`), the hardened convoy reroute after an ambush, and Live vs Abstract battle calibration (`battleK` 68.56 in `content/campaign.json`). Campaign events (radio traffic, consequences, contracts, FOB and sector changes) are written to the field journal and never drawn on screen, so play stays zero-HUD. Suppression adds a screen-edge dark tint (a visual effect like the hurt vignette).

Campaign controls and notes: `J` opens the contract board and digits `1`–`4` accept an offer. `L` opens the field journal. Hold `E` at FOB Site A (grid D3) to survey, build modules and repair: in zero-HUD a hold tick marks progress and a dry click means the site stock is short; each result goes to the field journal. On the tactical map, supply nodes show from intel 20, enemy garrison from intel 40, stock from intel 60 and hostile convoys from intel 40. The pause menu has **SAVE GAME**; the game also autosaves. **PLAY** on the start screen resumes the saved run when a valid save exists and starts a fresh run otherwise. Debug helpers: `__IRONVEIL__.simulateBattle(attacker?, defender?, options?)` compares Live and Abstract battle casualties, and `__IRONVEIL__.perf` / `perfReset()` show frame timers; `debugState()` returns the full campaign state.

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

- **Island valley and station:** procedural low-poly terrain reworked for a late-afternoon dusk, relay station K-7, helipad, containers and cover, guard towers with searchlights wired to the generator, camouflage nets over the supply point and briefing table, broken dry-stone field walls, farm strips with wheat, telegraph poles with wires, road shoulder and tyre ruts, checkpoint props, CC0 pine and dead trees, rocks, grass, shrubs, stumps and logs, asset crates, barrels, sandbags, generator, terminal, lamps and signs (every barrel and crate is destructible), and a supply cache. Thin breakaway objects react to fire, blasts and weather: two glass windows in the command post rear wall, a steel-framed glass wind screen on the pad, a plywood hoarding at the checkpoint and two canvas wind breaks (staging camp and helipad). Rounds pass through them, and each hit leaves a crack in glass or a hole or rip in the fill; a few hits or one nearby blast shatters glass, splinters plywood or tears canvas into falling debris, and canvas ripples in the wind and swings when struck (rips ride the cloth). The frame stays in place, and the broken fill leaves an open line for sight and movement.
- **Weapons (keys `1`–`5`):** each weapon has its own procedural first-person model with gloved hands, a role, and its own handling:
  - **MK18 carbine** — balanced 5.56 mm assault carbine. `AUTO` / `SEMI` / `3-RD BURST`.
  - **MP5 submachine gun** — fast 9 mm close-quarter weapon. `AUTO` / `3-RD BURST` / `SEMI`.
  - **M249 light machine gun** — 100-round belt-fed 5.56 mm support weapon. `AUTO` / `SEMI`. Steadier when prone, slow to raise.
  - **M40 marksman rifle** — scoped 7.62 mm bolt rifle. `SEMI`; aiming down sights shows a round scope view with a mil-dot reticle and a zeroing plate.
  - **M9 sidearm** — quick 9 mm pistol with the fastest raise and reload. `SEMI`.

  **Fire modes** (`B` cycles the selector; each change gives a selector click and the mode is saved per weapon): **SEMI** fires one round on each trigger press and ignores a held trigger, so every shot needs a new press. **3-RD BURST** fires three rounds on one press at the weapon's cadence; pulls during a running burst are ignored, so a held or tapped trigger cannot stack bursts, and the next burst needs a fresh press. **AUTO** fires at the weapon's rate of fire while the trigger is held. Recoil climbs with each shot and settles back toward the point of aim after the burst. Spread grows with sustained fire (bloom), movement, jumping and stance. Aiming down sights lines the eye up behind each weapon's sight; on narrow windows the view model scales down and moves toward the centre to stay in frame. **Steady aim**: hold the steady key (`X` by default) while aiming to cut sight sway and breathing by up to 90%, speed up bloom recovery and tighten the cone of fire by up to 40%. Aiming cancels a sprint, so the sights come up even while Shift is held. Damage falls off with distance on every weapon. Reloads run in stages: magazine out, magazine in, bolt rack, each with its own sound. Firing ejects brass casings and muzzle smoke (neither shows through the scope), with a flash, recoil kick and weapon-specific gunshot audio (plus a kill-confirm tone on a down). `R` reloads.
- **Grenades (`G`):** thrown fragmentation grenades bounce on terrain, explode after a short fuse and hurt everyone and every vehicle in the blast radius. Carry 4; the supply cache refills them.
- **Ballistics:** simulated projectiles with gravity drop, swept raycasts, surface effects, thin-cover penetration, destructible props, barrel chain reactions and explosions. Rounds pass through glass, canvas and plywood and keep going to whatever is behind: glass and canvas keep most of their speed, plywood about 60%. Glass panes take a crack per hit and shatter, plywood splits and canvas tears, and the broken object no longer blocks sight or movement. Vehicle hulls can be shot and destroyed. Player hits on hostiles use three zones: a **head hit kills at once**, whatever the weapon or remaining health; a **torso hit** does normal damage and makes the hostile flinch; a **leg hit** limits mobility. One leg hit makes a hostile limp at half speed. A second leg hit puts it down on one knee: it stays put and keeps firing while it has a target or fresh contact, and crawls at a fifth of its speed when it has to move.
- **Cameras (`V`):** first-person and third-person on foot (with a visible low-poly operator body). Aiming down sights always uses the sights. Vehicles use a chase camera.
- **Vehicles (`F` enter / exit, `Q` switch seat):**
  - M1151 light tactical vehicle and M1126 APC, both with a gunner seat on an M2 .50 cal turret.
  - M35 cargo truck.
  - M1 main battle tank with a 120 mm cannon in the gunner seat (explosive shells, slow reload).
  - UH-1V utility helicopter: `W`/`S` forward and back, `A`/`D` yaw, `Space` climb, `C` or `Ctrl` descend. Land before exiting. Hard landings and collisions damage the hull.
  - Every vehicle has health, terrain-following or flight tilt, engine or rotor audio, grayscale-on-destruction wrecks, dust trails, and markers on the tactical map.
- **Close air support (`T`):** two Viper 1 A-10 gun runs per operation. Open the tactical map, move the cursor to a hostile, convoy or strongpoint, and press `T`. A jet makes a fixed strafing pass with cannon tracers, explosions, area damage and audio. Target range is 22–165 m, a 36 s rearm cooldown starts when the run is tasked (about 31 s between sorties), and targets within 22 m of you are rejected. When the cursor is on or beside a hostile vehicle, the run tracks it; hull damage is limited to hostile vehicles. Outside the map, `T` re-tasks the current waypoint. The map side panel shows sorties, cooldown and run status; narrow screens show a compact CAS strip instead.
- **Stealth and detection:** hostile sight range scales with daylight, weather (haze/overcast), stance and concealment. Darkness is strongest at night; overcast cloud also dims light and thickens fog. Crouching (`C`) and going prone (`Z`) shrink the silhouette, bushes and wheat hide a standing operator, tall grass hides only a crouched or prone one, tree canopies give partial concealment and camo nets hide anyone underneath. There is no stealth readout on screen; watch the light, the weather, your stance and the cover you stand in. Footsteps still make noise by stance. Gunshots are heard as before and a muzzle flash briefly cancels darkness and foliage concealment while lighting nearby ground; hostiles in line of sight turn toward the flash and search the spot. The station generator toggles power: running it lights the two floodlights and two tower searchlights, exposing anyone inside their pools near the pad; hold `E` again to cut the lights and reopen a dark route (the relay terminal needs power).
- **Hostile AI (10 soldiers in two fireteams)** and **Bravo squad (3 soldiers)** with cover, radio call-outs and bursts. Hostiles carry the asset carbine and fight with **bounding overwatch**: the element that spots the contact becomes the base of fire (takes cover and suppresses, with longer bursts and lower accuracy), while the other element bounds in pairs to flank cover off the contact's shoulder. Bounds zig-zag to alternate sides and close the range; roles swap when a bound is set or its timer runs out. Freshly alerted troops relay the contact one hop to their neighbours, and when sight is lost the teams keep pressing the last known position before searching and standing down. Bravo's **engage** order runs the same idea on a smaller scale: one member is the base of fire while the others bound to flank cover, and the base role rotates. Follow / hold / move / engage orders are issued with `Q`; the campaign orders assault, suppress, flank left, flank right and treat join them (`Q` then `1`–`9`; the Move order uses your map waypoint when one is set). The road convoy (armed LTV and truck) patrols the valley road north of the staging camp. Alerted lookouts have a 46 m base sight range (modified by darkness, weather, stance, foliage and muzzle flashes), shorter than the distance from the garrison to the insertion point, so a firefight in the valley does not become crossfire on the staging area.
- **Tactical map (`Tab` local / `M` overview):** overhead map with relief, grid references, objective route, player, squad, last-known hostiles, vehicles, waypoint, cursor, close-air-support tasking and a force-status side panel. `-`/`+` or the wheel zooms. Left mouse places a waypoint; `T` tasks air support at the cursor. The simulation pauses while the map is open.
- **Inventory (`I`):** lists all five weapon slots with magazine and reserve ammo, plus grenades, medkits, health and current vehicle. Keys `1`–`5` switch weapons while it is open.
- **Valley Relay (the operation):** reach Relay Station K-7, start the station generator, bring the relay online at the terminal, then exfiltrate to the west ridge pickup. `PLAY` on the main menu starts it. The active objective is marked in the world, and its text is on the pause screen (`Esc`) and the tactical map. There is no operation or scenario picker.
- **Main menu and pause menu:** the main menu is the title and one **PLAY** button. **PLAY** resumes the saved run when a valid save exists and starts a fresh run otherwise. Pause (`Esc`) shows the current objective and has Resume, Save Game, Restart, Settings, Controls and Main Menu, a save status line and a strip of key reminders. The game also autosaves, and a finished run (complete or failed) clears the save slot, so the next PLAY starts fresh.
- **Settings** (saved in `localStorage`): mouse sensitivity, field of view, invert Y, master volume, sun shadows on/off, render scale 0.5–1.0, and a **CONTROLS** tab with every action's key or mouse binding. Click a binding and press a key or mouse button 1–5 to set it; a key already in use swaps with the old binding, Esc cancels, and **RESET DEFAULTS** restores the standard layout (it locks while a capture is armed). Digits `1`–`9` for menus, mouse look, the wheel and Esc stay fixed. Changes apply immediately; the Controls screen and pause key strip show the live bindings.
- **Day/night cycle and weather:** a full 24-hour day lasts 24 real minutes (`DAY_SECONDS` in `main.ts`). Sun position, sky colours, fog, light intensity and exposure blend through sunrise, day, sunset and night. Stars fade in at night. Weather cycles between clear, hazy and overcast, changing fog density, light and enemy sight range.
- **Zero-HUD play and menus (React + Tailwind CSS v4 + shadcn/ui):** in play there is no HUD: no objective plate, compass, clock, crosshair, vitals, stealth row, weapon block, vehicle block, interaction prompt, hit marker, kill feed or toast. The screen shows only the 3D world, the weapon viewmodel, the sniper scope overlay (M40), a red damage vignette that pulses at the edges when hit and stays on below 34% health, and a dark edge tint that fades in under suppressive fire (no meter). Information lives in world markers, the tactical map (`Tab`), the inventory (`I`), squad orders (`Q`), the pause screen (current objective, keys) and the after-action report. The main menu is a title screen with one PLAY button; settings, controls, pause and after-action screens, inventory, squad orders and the tactical map are built from shadcn/ui components (`Button`, `Card`, `Badge`, `Progress`, `Tabs`, `Slider`, `Switch`, `Kbd`, `Separator`) over a shared dark dusk-tactical theme. The Three.js engine and gameplay logic stay in plain TypeScript; React reads two small external stores through `useSyncExternalStore`.
- **Audio:** synthesized footsteps, gunfire, turret and cannon fire, reloads, impacts, explosions, radio cues, wind, engine and rotor loops, panned world gunfire.

## Controls

Every row below is the default binding. Change any of them in **Settings → CONTROLS**; the Controls screen and pause key strip always show your live bindings. Digits `1`–`9` used inside menus, the contract board and squad orders, mouse look, the wheel, Esc, Numpad `-`/`+` map zoom and `Ctrl` crouch (while Ctrl is not bound to an action) cannot be rebound.

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` | Move. In ground vehicles: throttle, brake/reverse, steer. In the helicopter: `W`/`S` forward/back, `A`/`D` yaw |
| `Mouse` | Look and aim; moves the cursor on the tactical map |
| Left mouse | Fire / turret fire; on the map: place waypoint |
| Right mouse | Aim down sights |
| `Shift` | Sprint while moving on foot (uses stamina). Aiming cancels the sprint |
| `X` | **Steady aim**: hold with aim (right mouse) to cut sway and breathing, speed up bloom recovery and tighten the spread cone |
| `Space` | Jump; climb in the helicopter |
| `C` (or tap `Ctrl`) | Toggle crouch; descend in the helicopter |
| `Z` | Toggle prone |
| `R` / `B` | Reload / cycle fire mode (`AUTO`, `3-RD BURST`, `SEMI` by weapon) |
| `1`–`5` | Carbine, SMG, LMG, marksman rifle, sidearm |
| `G` | Throw a grenade |
| `V` | First-person / third-person camera |
| `E` (hold) | Interact with station hardware / supply cache; hold at FOB Site A to survey, build modules and repair (progress ticks, a dry click means the stock is short); toggle the generator to cut or restore station lights |
| `F` | Enter or exit the nearest vehicle |
| `Q` | Squad orders on foot (then `1`–`9`: follow, hold, move, engage, assault, suppress, flank left, flank right, treat); switch seat in a vehicle |
| `H` | Use a medkit |
| `Tab` / `M` | Tactical map (local zoom / overview); `-` `+` or wheel zoom |
| `T` | Air support: on the map, strafe the cursor position; outside the map, re-task the waypoint |
| `I` | Inventory |
| `J` | Contract board: `1`–`4` accept an offer (`J` closes) |
| `L` | Field journal: events, sector summary, standing (`L` closes) |
| `Esc` | Pause: current objective, save, resume, restart, settings, controls, main menu |

## Assets and credits

All third-party models are CC0 (public domain) and stored under `public/assets/models/`:

| Pack | Author | Used for | Link |
| --- | --- | --- | --- |
| Ultimate Gun Pack | Quaternius | The carbine carried by soldiers (first-person weapons are procedural, built in code) | [OpenGameArt](https://opengameart.org/content/low-poly-guns-pack) |
| Ultimate Nature Pack | Quaternius | Pine and dead trees, rocks, bushes, grass, wheat, stumps and logs | [OpenGameArt](https://opengameart.org/content/low-poly-nature-pack-1) |
| Low-poly Squad Kit 1.0 | Toolbench | Sandbags, crates, barrels, generator, terminal, lamps, signs, fences, pipes, chest, table, chair, tree, rock | [Toolbench](https://toolbenchdev.com/gamedev/cc0-game-assets/low-poly-squad-kit) |

`scripts/convert-assets.py` bakes the gun and flora OBJ sources into `guns.json` and `flora.json` (vertex-coloured, flat shaded); squad-kit GLBs load through `GLTFLoader` and are recoloured at load. See [public/assets/models/LICENSES.md](public/assets/models/LICENSES.md) for the full licence notes.

## Library stack

| Concern | Library | Why |
| --- | --- | --- |
| Rendering | [Three.js](https://threejs.org/) | WebGL scene graph, shadows, fog, camera rigs, instancing. |
| UI | [React 19](https://react.dev/) + [Tailwind CSS v4](https://tailwindcss.com/) + [shadcn/ui](https://ui.shadcn.com/) (Radix UI) | HUD, menus, overlays and panels; shadcn components live in `src/components/ui/`. |
| Icons | [lucide-react](https://lucide.dev/) | UI icons. |
| Physics / collision | [Rapier 3D (compat)](https://rapier.rs/) | Kinematic character controller and raycasts for movement, ballistics, AI sight and vehicle collisions. |
| Procedural audio | [Tone.js](https://tonejs.github.io/) | Web Audio synthesis, noise beds, spatial panners and a shared listener. |
| AI navigation | Custom grid A* | See the note below. |
| Build / types | Vite + TypeScript | Fast dev server and strict type checking. |

**Navigation note:** The runtime does not use polygon navmesh zones. `NavMeshRuntime` builds a coarse walkable grid from downward physics rays at startup (about 1.6 m cells), caches cover points, and runs A* with string-pulling.

**Simplifications:** vehicles use kinematic driving and arcade helicopter flight (no wheel suspension or Rapier rigid bodies). AI soldiers fight on foot; they do not crew vehicles. Vehicle enter and exit is instant (no body animation). The island is the playable valley from the earlier build, not a full archipelago. There is no scenario editor or multiplayer yet.

## Architecture and communication

```
src/
├── main.ts                  # Game loop, state machine, player controller, Valley Relay mission, orchestration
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
│   ├── weaponSpecs.ts       # Weapon specs, fire modes, skins, view profiles, optional tuning fields
│   ├── weaponModels.ts      # Procedural first-person models, hands, sights, muzzle flash (merged per material)
│   ├── weaponFx.ts          # Brass casing and muzzle smoke pools
│   ├── Weapons.ts           # Weapon handling: RPM cadence, burst, bloom, recoil climb, ADS sight alignment, staged reloads, view-model pose and aspect fit
│   ├── Ballistics.ts        # Projectiles, gravity, damage falloff, hit zones (head / torso / legs), penetration, impacts, explosions, grenades, dust, tracers
│   ├── HealthSystem.ts      # Health, injury state, medkits, resupply
│   ├── Wounds.ts            # Wounds, bleeding and triage state machine (M2)
│   ├── Suppression.ts       # 0..1 suppression meter per soldier: near misses, bursts, decay (M2)
│   ├── Stamina.ts           # Stamina, carried load and movement / aim modifiers (M2)
│   ├── Comms.ts             # Shout / radio range, contact loss and buffered squad orders (M2)
│   ├── SquadCommands.ts     # Squad command set and order validation: assault, suppress, flank, treat (M2)
│   └── BattleCalibration.ts # Live vs Abstract battle model and battleK calibration (M5)
├── ai/
│   ├── Perception.ts        # Nav grid + A*, cover search, sight cones and hearing
│   ├── Stealth.ts           # Darkness, weather, lamp, stance, foliage and muzzle-flash visibility model
│   ├── EnemyAI.ts           # Hostile state machine, fireteam bounding overwatch, suppression, radio, soldier models
│   ├── SquadAI.ts           # Bravo behaviour for follow / hold / move / engage and campaign orders (base of fire + flanking bounds)
│   └── TacticalAI.ts        # Cover scoring, flank planning and lean-out fire windows (pure geometry, M2)
├── vehicles/
│   └── Vehicles.ts          # LTV, truck, APC, tank, helicopter: models, driving/flight, seats, turrets, damage
├── support/
│   └── AirSupport.ts        # Viper 1 close air support: sortie limits, attack run, jet model, events
├── campaign/
│   ├── CampaignDirector.ts  # Faction strategic AI: orders, raids, convoy and contract scheduling (M3)
│   ├── ContractBoard.ts     # Contract offers, acceptance (J, 1–4), progress and standing (M3)
│   ├── Loyalty.ts           # Sector loyalty rules and journal deltas (M3)
│   ├── SectorState.ts       # Pure sector state helpers: simulation tiers, intel, loyalty
│   ├── Streaming.ts         # Three logical sectors, streaming tiers and runtime activation
│   └── WorldGen.ts          # World generation from content/sectors.json and sites
├── intel/
│   └── IntelSystem.ts       # Per-sector intel from sight, optics and contracts; map reveals (M3)
├── logistics/
│   ├── SupplyGraph.ts       # Abstract supply nodes, stock and routes (M1)
│   ├── ConvoySystem.ts      # Live convoys on routes: dispatch, ambush, reroute, delivery (M1)
│   └── FobSystem.ts         # FOB Site A: survey, modules, upkeep, repair and raids (M4)
├── save/
│   ├── SaveSchema.ts        # Save v5 schema and migrations from v1–v4 (M0)
│   └── SaveStore.ts         # localStorage slot (ironveil-save-v1), size and error status
├── ui/
│   ├── store.ts             # hudStore (slim snapshot + damage flash), uiStore (screens, panels, overlays), actions
│   ├── UiApp.tsx            # React root: picks the active screen, panel or overlay
│   ├── mount.tsx            # Mounts the React tree into #ui-root
│   ├── components/          # HudLayer, StartScreen, Panels, ModalScreens, Overlays (Tailwind + shadcn/ui)
│   ├── HUD.ts               # Facade over the stores: screen switching, slim snapshot, damage flash
│   ├── TacticalMap.ts       # Facade over the map overlay; mapRenderer.ts draws the canvas
│   ├── CommandMenu.ts       # Facade for squad orders and roster
│   ├── ContractPanel.ts     # Contract board overlay (J), mounted into the DOM
│   ├── JournalPanel.ts      # Field journal overlay (L), mounted into the DOM
│   └── Inventory.ts         # Facade for the loadout overlay
├── components/
│   └── ui/                  # shadcn/ui components (radix-nova style)
├── lib/
│   └── utils.ts             # cn() class merge helper
├── types/
│   └── index.ts             # Shared interfaces, Team enum, settings, snapshots
├── content/                 # Campaign tuning JSON: campaign, combat, contracts, convoys, factions, resources, sectors, sites, wounds
└── style.css                # Tailwind v4 entry, shadcn tokens, dusk-tactical menu/overlay/scope/map styles
```

**Dependency direction:** `main.ts` constructs and owns every system. `Physics`, `Renderer`, `Audio` and `Input` know nothing about gameplay. `Environment` asks `Physics` for colliders and exposes props, interactables, the height function and markers. `Weapons` emits shot requests; `Ballistics` knows only `Physics`, `Environment` and hit targets. `EnemyAI` and `SquadAI` emit events; they never touch health, audio or the DOM. `VehicleSystem` takes input and returns state, shots and damage results; `main.ts` resolves explosions and HUD. UI facades push snapshots into the stores; React components render them.

**One playing frame:**

1. `Input.consumeFrame()` returns movement axes, one-shot presses (map, inventory, vehicle, perspective, grenade, seats, zoom, weapon slots), wheel delta, look delta and fire/reload/aim flags.
2. Map, inventory and command overlays consume input first; the map and inventory pause the simulation.
3. World clock and weather advance; `Renderer.setTimeOfDay()` updates sky, sun, fog and stars.
4. On foot: `PlayerController.prepareMovement()` → `Physics.step()` → `finishMovement()` (first-person) or the third-person camera, then `WeaponSystem.update()` → shots, recoil, reload. In a vehicle: `VehicleSystem.update()` → chase camera → turret fire → dust and engine audio.
5. Player movement and gunfire emit sound stimuli to the AI managers.
6. AI updates and events are processed; close air support steps and resolves gun-run impacts; grenades and projectiles step; impacts apply damage, explosions, vehicle destruction and ejection.
7. Interaction → `MissionManager.update(player, dt, kills)` → objective marker, HUD snapshot → `Renderer.update(dt)` → `Renderer.render()` → low-poly render stats.
8. The campaign layer runs the sector simulation tiers, intel, convoys, director, contract board, FOB, squad comms, wounds / suppression / load rules and the autosave check.

## Balance and next steps

- Tuning lives in: `WEAPON_SPECS` and `VIEW_PROFILES` (`combat/weaponSpecs.ts`), `VEHICLE_SPECS` and `SPAWNS` (`vehicles/Vehicles.ts`), enemy/squad spawns and sight ranges (`ai/EnemyAI.ts`, `ai/SquadAI.ts`), stealth factors (`ai/Stealth.ts`), campaign data in `content/*.json` (campaign, combat, contracts, convoys, factions, resources, sectors, sites, wounds), and `buildMission()` / `VALLEY_RELAY_COMPLETE_COPY` / `DAY_SECONDS` (`main.ts`).
- UI components live in `src/components/ui/` (shadcn/ui) and `src/ui/components/` (game screens). Add shared components with `npx shadcn@latest add <name>`.
- **Next ideas:** AI using vehicles, a larger island with villages and rivers, a scenario editor, baked navmesh, refined vehicle physics and more close-air-support airframes (napalm, smoke, medevac).

## Design documents (open-world expansion)

The expansion design lives in `docs/`:

- [01 Architecture and data schemas](docs/01-architecture-and-schemas.md) — regions, sectors, simulation tiers, streaming, content files, save format, performance budgets.
- [02 Core gameplay loops](docs/02-gameplay-loops.md) — recon to strike, FOB building, convoys, contracts, campaign director, loyalty.
- [03 Tactical combat rules](docs/03-combat-rules.md) — wounds and triage, suppression, comms, encumbrance, squad orders, cover and flank AI, off-screen battle model.
- [04 MVP vertical slice plan](docs/04-mvp-vertical-slice.md) — the smallest build that proves the system, with milestones and checks.

## Legacy prototype

The previous JavaScript prototype is archived in `legacy/` for reference. It is not part of the TypeScript build and is not loaded by `index.html`.
