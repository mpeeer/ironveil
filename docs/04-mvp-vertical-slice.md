# IRONVEIL Expansion — 04 MVP Vertical Slice Plan

Goal: the smallest playable build that proves the open world, logistics and tactical combat work together. One region, one road, one depot, one enemy convoy, one FOB. One full recon → strike → consequence loop.

## 1. Slice statement

In the slice, the player:

1. Starts at Duskwatch Valley base with a squad and an empty contract board.
2. Sees an ambush contract on the board that requires recon (intel 40) of the K-7 Relay Depot sector.
3. Scouts the depot on foot or by helicopter, marks a convoy route, and gains intel. The contract unlocks.
4. Sets an ambush on the road, suppresses the escort, destroys or captures the fuel truck. The Cinder Front loses 60 fuel.
5. Sees the consequence: the K-7 depot now sends a smaller, heavier-escorted convoy on a different route. The town's loyalty shifted.
6. Builds a FOB (survey + supply cache + helipad) near the road to extend supply and range. Sees deliveries arrive from base by convoy.
7. Saves, reloads, and the world state matches: node stock, sector intel/control, destroyed props, built FOB, contracts.

That is the vertical slice: it proves streaming, the campaign director, supply, convoys, FOB, tactical combat, and persistence.

## 2. Scope

### In the slice

| Area | Included | Notes |
| --- | --- | --- |
| World | Existing Duskwatch Valley as one region; add 2 map-only neighbour sectors with generated terrain and a road link | No new art. Reuse procedural terrain builder. |
| Sectors | 3 sectors: `duskwatch:home`, `k7`, `north_road` | 250 m grid on the existing map bounds (map is ~120 m × 140 m, so use sectors sized to the current map for the slice: 3 logical sectors) |
| Factions | `halcyon`, `cinder`, `saltworks` (Saltworks as passive trader/enemy-of-Cinder only in data) | Saltworks needs no full orders in slice |
| Supply nodes | home depot (Halcyon), K-7 depot (Cinder), 1 fuel source, 1 town, 1 supply cache, FOB site | Convoys: 2 routes |
| Convoys | Cinder fuel/ammo convoy on route 1; Halcyon supply convoy to player FOB | Token in Cold/Warm, Live trucks when near player |
| FOB | Survey, supply cache, helipad, armory, aid station, radio mast. No 3D base-building UI beyond a site prompt and module list. | One FOB site |
| Contracts | 4 templates: `recon_sector`, `ambush_convoy`, `defend_fob`, `resupply_run` | Board UI in existing menu style |
| Combat | Wounds (6 zones, bleeding, 3 states), triage (medkit + aid station), suppression meter, stamina/load, comms contact check, new squad orders (move, hold, assault, flank, suppress, treat) | Uses existing weapons, vehicles, AI, HUD |
| AI | Cover scoring upgrade, flank coordination for 1 fire team, enemy defensive roles; no AI vehicle crews driving in Live tier (convoy trucks are scripted along route) | Reuse existing nav grid |
| Campaign | Director ticks: 2 orders per faction max: `resupply`, `reinforce`, `raid_convoy`. Sector control and loyalty update from journal | |
| Save | Full save/load with version 1, autosave on milestones + manual save in pause menu | IndexedDB or localStorage |
| Streaming | Active ring of sectors, Live/Warm/Cold tiers, delayed build | Slice has 3 sectors; prove tier transitions with smoke test |

### Out of the slice (later)

- Multiple regions and fast travel-free long-range travel.
- New factions beyond 3 (faction data supports adding them).
- AI driving vehicles in Live combat.
- Additional FOB sites, defense tiers, AA.
- Support calls (artillery, air) — only the radio mast gate is proven.
- Cove/weather effects on comms.
- Trader economy with Saltworks.
- Full contract board faction browse.
- Migration of old build 0.3 saves (no save exists yet in build 0.3; start fresh at version 1).

## 3. Build order and milestones

Each milestone ends with something playable and a short check list.

### M0 — Seams and save foundation (1 week)

- Add `src/save/SaveSchema.ts`, `SaveStore.ts`, `src/campaign/WorldGen.ts`, `SectorState.ts`.
- Define sector state for the 3 slice sectors and node states for 5 nodes.
- Generate the 2 extra sectors on the existing terrain edge. Stream them.
- Save/load the static world + player + existing build state.
- **Accept:** start game, move across sector border with no loading screen, save, reload, position and destroyed crates match. Save size < 50 KB.

### M1 — Supply graph and convoy tokens (1–2 weeks)

- `content/resources.json`, `content/factions.json`, `content/sites.json`.
- `SupplyGraph`: nodes, stock, production, routes, dispatch; abstract convoy tokens moving on routes at Cold tier.
- `ConvoySystem`: materialize a convoy as trucks + escort soldiers within 700 m (Live), else token.
- HUD: node/convoy info on the tactical map under intel limits.
- **Accept:** a Cinder convoy leaves K-7 and arrives at its destination; stock moves correctly; destroying the Live convoy cancels the delivery and writes a journal entry.

### M2 — Combat rules (1–2 weeks)

- `Wounds.ts` with zone table and bleed; integrate with existing health, HUD, medkits; add bleed indicator and treatment progress.
- `Suppression.ts` with near-miss events from `Ballistics`; apply aim/move penalties to player and AI.
- Stamina/load from inventory.
- `Comms.ts` contact check (squad radio 500 m, shout 25 m; relay from base radio).
- `SquadCommands.ts`: add orders `assault`, `suppress`, `flank`, `treat`; order delay; UI in existing command menu.
- `TacticalAI.ts`: cover scoring, lean-out fire, flank plan for 2 soldiers + base of fire.
- **Accept:** a 3-soldier squad ordered to flank suppresses and flanks a Cinder fire team; a soldier with a bleeding arm loses accuracy and reload speed; out of radio range, orders do not arrive until contact returns.

### M3 — Director, loyalty, contracts (1–2 weeks)

- `CampaignDirector` tick: intel updates, sector control, 2 orders per faction (`resupply`, `reinforce`, `raid_convoy`), abstract battle resolution.
- `IntelSystem`: recon gain from sight/binoculars, decay, map reveal bands.
- `Loyalty.ts`: journal-driven updates from combat events (collateral, convoy ambush, defence).
- `ContractBoard`: 4 templates, generation, offer/accept/active/complete/expire, rewards and consequences, contract UI.
- **Accept:** accept "Interdict K-7 Convoy" → recon K-7 → contract becomes active → destroy convoy → fuel denial is reflected in Cinder stocks and a new `reinforce` order appears. Town loyalty changes and is visible in the journal.

### M4 — FOB loop (1 week)

- `FobSystem`: FOB site prompt, module build with supplies and hold E, module effects (cache storage, armory resupply, aid station heal, helipad + radio mast as data flags).
- FOB as a supply node: Halcyon convoy dispatches from home depot to FOB; upkeep drains.
- Defend FOB contract triggers when a Cinder `raid_convoy`/attack order targets the area.
- **Accept:** build survey + supply cache + helipad; supplies arrive by convoy; FOB upkeep drains stock; enemy raid damages the FOB; repairing with parts restores it.

### M5 — Slice polish and verification (1 week)

- On-screen consequence feedback, journal screen, radio messages.
- Calibration test for Live vs Abstract battles (debug command); tune `k` within ±15%.
- Performance pass against budgets in doc 01 §7.
- **Accept:** the full 7-step slice scenario runs in one session; save/reload at each step restores state; frame budget holds on the test machine with 3 sectors loaded.

## 4. Concrete first tasks in the existing repo

1. `src/campaign/SectorState.ts` — sector type + defaults, pure functions (no Three.js).
2. `content/` folder — add the five JSON files with the slice data.
3. `src/save/SaveSchema.ts` + `SaveStore.ts` — version 1 schema, load/save, migration slot, autosave hooks in `main.ts`.
4. `src/logistics/SupplyGraph.ts` — nodes/edges, production/consumption tick, dispatch table, convoy token on edge progress; pure logic testable without rendering.
5. `src/campaign/Streaming.ts` — sector tier assignment, build queue budget; wire to existing `Environment` builders.
6. Extend `src/types/index.ts` with shared contracts (`SectorId`, `ResourceKind`, `FactionId`, `IntelMap`, `WoundState`, `ContractState`).
7. Update `src/world/MissionManager.ts` so contracts can be objectives, or put a thin adapter from contract targets to existing objectives. Keep MissionManager for the in-field objective chain.

Keep new systems free of DOM and Three.js imports so they can be unit-tested in Node with `node --test` (no new test framework needed). The project has no test runner yet; add `"test": "node --test dist-tests/**/*.test.js"` only if the team wants it. Otherwise use a debug script under `?debug=1`.

## 5. Tests and verification

| Check | Method |
| --- | --- |
| Typecheck + build | `npm run typecheck`, `npm run build` (existing) |
| Pure logic | Node test files for `SupplyGraph`, `IntelSystem`, contract generation, wounds: given a state, expect a result |
| Save round-trip | Save, reload, compare state hash |
| Tier transitions | Debug command moves player between tiers, compares death counts and stock changes for a scripted battle |
| Battle calibration | Live vs Abstract battle casualty difference within ±15% |
| Performance | `window.__IRONVEIL__.perf` frame/tick timers under the slice scenario; no frame > 33 ms over 60 s |
| Full slice scenario | Manual script with the 7 steps; save at each step |

## 6. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Live vs Abstract results diverge | Players feel cheated when off-screen battles differ | Same tables, shared RNG streams, calibration command and test |
| Streaming hitch when crossing regions | Visible stutter | Frame-budgeted build queue from M0; LRU cache; measure early |
| AI spikes with flank planning | Frame drops in fights | Stagger AI ticks, cap path requests per frame, reuse cover/nav caches from M2 |
| Save format churn during M1–M4 | Old saves break | Version field from day one; migration stubs; test save fixture |
| Scope creep in contract kinds | Slice slips | Only 4 templates in the slice; others are data entries added later |
| FOB balance (too cheap or too strong) | Logistics loop trivialized or ignored | All costs and upkeep in `content/sites.json`; tune after M4 without code changes |

## 7. What "done" looks like

- The player completes one contract chain from recon to strike to FOB build.
- The world reacts in visible ways to the player's action (smaller convoy, reroute, loyalty change, order in journal).
- Reloading the save shows the same world state.
- The full loop runs inside the frame budget on the test machine.
- All numbers touched by the designer live in `content/*.json`.
