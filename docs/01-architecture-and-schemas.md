# IRONVEIL Expansion — 01 Architecture and Data Schemas

This document covers the world model, streaming, simulation tiers, module layout, data-driven content rules, persistence, and performance budgets for the open-world campaign layer.

It builds on the existing build 0.3 stack: Three.js, Rapier, Tone.js, Vite, TypeScript.

## 1. World model

Three levels:

| Level | Size | Purpose |
| --- | --- | --- |
| **Region** | 2 km × 2 km | Streaming unit and campaign map unit. Has its own seed, biome set, road graph and site list. |
| **Sector** | 250 m × 250 m (8 × 8 per region) | Smallest unit of territory control, loyalty, intel and strategic simulation. |
| **Site** | One placed location | Station, depot, town, bridge, FOB site, cache. Sites live inside sectors. |

The world is **generated from a seed**. A save stores only the difference from the generated baseline. This keeps saves small and lets us add content later without breaking old saves.

```
worldSeed 48291
 └── region "duskwatch"  (deterministic terrain, roads, sites)
      └── sector "duskwatch:3,5"  (state stored in save)
           └── sites: site_k7, site_fob_a, site_town_1
```

### Seamless streaming

- **No loading screens.** The world is split into region tiles. Terrain, colliders and meshes stream in around the player.
- **Active ring:** the player's region plus one ring of neighbours (3 × 3 regions, 6 km × 6 km) always exists in memory as data. Only the inner ring has meshes and colliders.
- **Build queue:** one region mesh build per frame at most, spread over frames (terrain first, then road, then props, then structures). Nearest region first.
- **Colliders** are created from the same deterministic site definitions, so physics matches the visual build.
- **Unloading:** a region outside the active ring drops its meshes and colliders. Its data state moves to Cold tier and stays in memory.
- **Determinism rule:** gameplay logic must never depend on which tier a region is in. Tier only chooses how much detail we simulate now, not the result. All random draws come from named RNG streams (see §6).

## 2. Simulation tiers (LOD)

Each sector and each entity group is simulated at one tier. Tiers change as the player moves, but outcomes must agree.

| Tier | When | Entities | Tick | What runs |
| --- | --- | --- | --- | --- |
| **Live** | Inside 700 m of player | Individual soldiers, vehicles, props | Every frame (60 Hz) | Full physics, AI, ballistics, rendering. |
| **Warm** | Inside active ring, outside 700 m | Squad-sized groups as tokens, convoy tokens | 2 Hz | Group movement on nav/road graph, simplified contact resolution, no rendering. |
| **Cold** | Outside active ring | Sector state, node stocks, convoys as numbers | 1 Hz (sector), 0.2 Hz (factions) | Territory, supply flow, order progress, abstract battles. |
| **Frozen** | Never visited / no events | Sector state only | On event | Stored state; catches up by fast-forward on entry. |

Tier transition rules:

1. Live → Warm: soldiers merge into their group token (count, health, ammo, morale, position). Vehicles become vehicle tokens.
2. Warm → Live: the group token spawns soldiers at legal nav points near the token position. Deaths from abstract combat are applied before spawn.
3. Cold → Warm/Live: fast-forward sector events from the last processed campaign tick to now (bounded to 5 campaign minutes of catch-up work, then resolve the rest in aggregate).

**Rules that keep tiers honest:**
- Combat above Live tier resolves with the same tables as Live (see doc 03), using expected values and seeded RNG.
- A group token carries its actual members, so nothing is invented on spawn.
- An ambushed convoy in the Warp tier pauses and resolves by the ambush rules. If the player is near, the convoy drops to Live.

## 3. Runtime architecture

New modules fit beside the existing `src/` layout. `main.ts` stays the owner and wires systems together.

```
src/
├── campaign/
│   ├── WorldGen.ts          # Region/sector/site/road generation from seed
│   ├── Streaming.ts         # Active ring, build queue, Live/Warm swap
│   ├── SectorState.ts       # Control, loyalty, intel, garrison, alert
│   ├── CampaignDirector.ts  # Faction strategic AI, order queue, campaign clock
│   ├── ContractBoard.ts     # Contract templates, generation, tracking
│   └── Loyalty.ts           # Civilian loyalty and consequence rules
├── logistics/
│   ├── SupplyGraph.ts       # Nodes, road edges, routes, flow solver
│   ├── ConvoySystem.ts      # Convoy spawn, movement, ambush, escort, loot
│   └── FobSystem.ts         # FOB sites, build steps, modules, upkeep
├── combat/
│   ├── Wounds.ts            # Extended hit zones, wound states, triage
│   ├── Suppression.ts       # Suppression meter and effects
│   ├── Comms.ts             # Radio ranges, relays, order delay, jamming
│   └── SquadCommands.ts     # Extended squad orders and task state machine
├── ai/
│   └── TacticalAI.ts        # Cover scoring, flank coordination, roles
├── intel/
│   └── IntelSystem.ts       # Recon, contact decay, intel per sector
└── save/
    ├── SaveSchema.ts        # Versioned save types + validation
    └── SaveStore.ts         # localStorage / IndexedDB read-write, migration
```

Data files live in `content/` and load as JSON:

```
content/
├── factions.json
├── resources.json
├── sectors.json        # tuning: loyalty, unrest, capture rules
├── sites.json          # site blueprints and FOB modules
├── convoys.json
├── contracts.json      # contract templates
├── wounds.json
├── weapons_ext.json    # armor, penetration, suppression per weapon
└── campaign.json       # tick rates, tier radii, budget values
```

**Dependency direction:** `CampaignDirector` never touches Three.js or Rapier. It reads sector/node/order state and writes orders. `Streaming` reads sector data and asks `Environment`-style builders for meshes and colliders. `ConvoySystem` owns convoy tokens; it asks `SupplyGraph` for routes and `Streaming` to materialize a convoy in Live tier. `main.ts` owns the clock and passes the same `dt` to all systems.

**Single update order per frame:**

1. Input and player update (existing).
2. `Streaming.update(playerPos)` — tier changes, mesh build budget.
3. `CampaignDirector.tick(campaignTime)` — faction orders, contract expiry.
4. `SupplyGraph.tick(flowDt)` — production, consumption, dispatch.
5. `ConvoySystem.update(dt)` — token move or Live vehicles.
6. `IntelSystem.update(dt)` — contact age, intel decay.
7. Combat/AI update (existing, plus `TacticalAI`, `Wounds`, `Suppression`, `Comms`).
8. `SaveStore` autosave if dirty and interval passed.

## 4. Data-driven content rules

- Any number a designer tunes goes in `content/*.json`, not in code.
- Code reads JSON into typed structures at startup. A small validator in `SaveSchema.ts` / content loader checks required fields and ranges, and logs a clear error with the file and key.
- Content files are hot-reloadable in dev mode (`import.meta.hot`), so tuning does not need a full restart.
- New content (weapons, contract templates, FOB modules, factions) is added by adding a record, not by adding a class.
- IDs are stable strings. Never derive gameplay meaning from array index or display name.

## 5. Schemas

### 5.1 Sector

```json
{
  "id": "duskwatch:3,5",
  "region": "duskwatch",
  "grid": [3, 5],
  "biome": "valley",
  "coverDensity": 0.43,
  "roads": ["road_k7_north", "road_k7_east"],
  "sites": [
    { "id": "site_k7", "kind": "station", "nodeId": "depot_k7", "pos": [12, 4, 40] },
    { "id": "site_town_1", "kind": "town", "pos": [-34, 6, 55] },
    { "id": "site_fob_a", "kind": "fob_site", "pos": [-20, 6, 18] }
  ],
  "state": {
    "control": "cinder",
    "controlStrength": 0.7,
    "loyalty": 62,
    "unrest": 0.2,
    "intel": { "halcyon": 40, "cinder": 55, "saltworks": 20 },
    "garrison": { "cinder": 6, "halcyon": 0 },
    "alert": 0.3,
    "lastEventAt": 4210.5
  }
}
```

| Field | Meaning |
| --- | --- |
| `control` | Faction id that owns the sector. `"neutral"` allowed. |
| `controlStrength` | 0..1. Fraction of control points held by the owner. |
| `loyalty` | 0..100 civilian attitude toward the player's faction (`halcyon`). |
| `unrest` | 0..1. High unrest slows production and raises raid chance. |
| `intel[faction]` | 0..100. How much the faction knows about enemy activity in this sector. |
| `garrison` | Soldiers per faction present in Cold tier. Live units replace these when materialized. |
| `alert` | 0..1. How ready local defenders are. Rises with player gunfire and raids. |

### 5.2 Supply node

```json
{
  "id": "depot_k7",
  "kind": "depot",
  "name": "K-7 Relay Depot",
  "sector": "duskwatch:3,5",
  "owner": "cinder",
  "pos": [12, 4, 40],
  "capacity": { "fuel": 400, "ammo": 300, "meds": 150, "parts": 100, "replacements": 20 },
  "stock":    { "fuel": 220, "ammo": 160, "meds": 40,  "parts": 30,  "replacements": 8 },
  "productionPerHour": { "fuel": 0, "ammo": 0, "meds": 0, "parts": 0, "replacements": 0 },
  "consumptionPerHour": { "fuel": 1.5, "ammo": 0, "meds": 0.4, "parts": 0.2, "replacements": 0 },
  "routes": ["route_k7_front", "route_k7_south"],
  "operational": true,
  "captureValue": 0.35
}
```

Node kinds: `source` (produces one resource), `depot` (stores and ships), `fob` (player or faction built, consumes upkeep, projects supply), `cache` (hidden, lootable), `town` (civilian, gives replacements and intel if loyalty is high).

Rules:
- Stock is clamped to `capacity`.
- A node with `operational: false` (sabotaged or destroyed) produces nothing, ships nothing and can be repaired with `parts`.
- Supply is physical. A stock change at a depot reaches a front FOB only through a convoy.

### 5.3 Road edge and route

```json
{
  "id": "road_k7_north",
  "from": [12, 40],
  "to": [-20, 18],
  "sector": "duskwatch:3,5",
  "width": 7.0,
  "class": "main",
  "surface": "dirt",
  "blocks": ["sector:duskwatch:3,5", "sector:duskwatch:3,4"],
  "ambushSites": [
    { "pos": [-4, 6, 26], "coverScore": 0.8, "fieldsOfFire": 0.7, "escapeRoutes": 2 }
  ],
  "threat": { "halcyon": 0.35, "cinder": 0.1, "saltworks": 0.2 }
}
```

`threat[faction]` is the estimated risk on that edge from that faction. It drives convoy route choice, escort size and enemy route planning.

### 5.4 Faction order

```json
{
  "id": "ord_cinder_014",
  "faction": "cinder",
  "type": "reinforce",
  "target": { "kind": "sector", "id": "duskwatch:4,2" },
  "priority": 0.8,
  "allocated": { "troops": 12, "fuel": 60, "ammo": 120, "meds": 10, "parts": 0, "replacements": 2 },
  "state": "executing",
  "createdAt": 3.4,
  "etaAt": 3.9,
  "progress": 0.4,
  "reason": "hold_fob_under_pressure"
}
```

Order types: `advance`, `defend`, `reinforce`, `resupply`, `raid_convoy`, `patrol`, `build`, `recruit`, `withdraw`.

Order states: `queued → executing → done | failed | aborted`. Each order holds its allocated resources until done or aborted.

### 5.5 Contract

```json
{
  "id": "con_003",
  "template": "ambush_convoy",
  "issuer": "halcyon",
  "title": "Interdict K-7 Fuel Run",
  "brief": "A Cinder fuel convoy leaves K-7 at dawn and heads north.",
  "targets": { "convoyId": "conv_12", "sector": "duskwatch:2,4", "routeId": "route_k7_front" },
  "window": { "startDay": 3.5, "endDay": 3.75 },
  "requirements": { "minIntel": 30, "gear": ["explosives"], "minParty": 1 },
  "rewards": {
    "supply": { "ammo": 80, "fuel": 40 },
    "standing": { "halcyon": 5 },
    "loyalty": { "duskwatch:2,4": 4 }
  },
  "consequences": {
    "complete": [
      { "type": "sector.unrest", "sector": "duskwatch:3,5", "delta": 0.15 },
      { "type": "faction.order", "faction": "cinder", "order": "resupply", "priority": 0.9 }
    ],
    "fail": [
      { "type": "loyalty", "sector": "duskwatch:2,4", "delta": -6 }
    ]
  },
  "state": "offered"
}
```

Contract states: `offered → accepted → active → complete | failed | expired`. Consequence effects are data. `Loyalty.ts` and `CampaignDirector` apply them; no contract type needs its own code branch for effects.

### 5.6 Save file

```json
{
  "version": 1,
  "meta": {
    "saveId": "local-1",
    "createdAt": "2026-12-20T10:00:00Z",
    "updatedAt": "2026-12-20T10:42:13Z",
    "playtimeSec": 2520,
    "worldSeed": 48291,
    "campaignDay": 3.42,
    "campaignClock": 0.42
  },
  "player": {
    "pos": [4.2, 5.1, 33.8],
    "yaw": 1.2,
    "stance": "crouch",
    "health": 0.74,
    "wounds": [{ "zone": "left_arm", "type": "bleeding", "severity": 0.4 }],
    "stamina": 0.8,
    "loadKg": 17.4,
    "inventory": { "weapons": ["mk18"], "ammo": { "556": 120, "9mm": 30 }, "medkits": 2, "grenades": 3 },
    "squad": ["sgt_keller", "cpl_reyes"]
  },
  "sectors": {
    "duskwatch:3,5": {
      "control": "cinder", "controlStrength": 0.7, "loyalty": 62, "unrest": 0.2,
      "intel": { "halcyon": 40, "cinder": 55, "saltworks": 20 },
      "garrison": { "cinder": 6, "halcyon": 0 }, "alert": 0.3
    }
  },
  "nodes": {
    "depot_k7": { "owner": "cinder", "operational": true, "stock": { "fuel": 220, "ammo": 160 } }
  },
  "routes": {
    "route_k7_front": { "blocked": false, "threat": { "halcyon": 0.35 } }
  },
  "factions": {
    "cinder": { "resources": { "fuel": 300, "ammo": 400 }, "relations": { "halcyon": -1, "saltworks": 0.2 } }
  },
  "orders": [ { "id": "ord_cinder_014", "state": "executing", "progress": 0.4 } ],
  "convoys": [],
  "contracts": [],
  "fobs": [
    { "id": "fob_1", "sector": "duskwatch:4,5", "modules": ["helipad", "armory"], "buildProgress": 1 }
  ],
  "worldDeltas": {
    "propsDestroyed": ["crate_12", "barrel_7"],
    "vehicleStates": [{ "id": "m1_1", "health": 0.2, "destroyed": false }]
  },
  "journal": [
    { "day": 3, "t": 1200, "type": "sabotage", "sector": "duskwatch:3,5", "faction": "cinder", "magnitude": 0.6 }
  ],
  "rng": { "campaign": 1928371, "sector:duskwatch:3,5": 99182 }
}
```

**Persistence rules:**

- Save stores **deltas** from the generated world. Only visited or changed sectors appear in `sectors`, `nodes` and `routes`.
- **RNG streams** are stored as counters per named stream, so reload gives the same future.
- **Journal** is an append-only list of player-caused events. Loyalty and faction reactions read from it. Keep the last 500 entries plus live aggregates.
- **Version + migration:** every schema change bumps `version`. A migration function reads old saves and writes the new shape. Unknown keys are dropped with a warning.
- **Autosave** on: contract accept/complete, FOB step complete, convoy resolved, sector control change, every 60 s of play, and on pause/exit.
- Storage: `localStorage` for small saves (< 2 MB), IndexedDB after that. Write to a temp key first, then swap.

## 6. Determinism and RNG

- One `Rng` class with named streams, e.g. `campaign`, `sector:<id>`, `convoy`, `contract:<n>`.
- Each draw advances that stream's counter. Counters are saved.
- Tier changes must not consume different numbers of draws from shared streams. Cold/Warm resolution draws from its own `sector:<id>` stream, so a live battle does not shift campaign outcomes elsewhere.

## 7. Performance bottlenecks and budgets

Real risks come first. Each has a concrete rule.

| Risk | Why it hurts | Rule / budget |
| --- | --- | --- |
| **Region build hitch** | Generating terrain, colliders and props for a 2 km tile in one frame can stall 100+ ms. | Build over frames, max 4 ms per frame; one step per frame from a queue. Cache built geometry per seed in memory. |
| **Rapier collider count** | Thousands of prop colliders make physics step slow. | Near props: full colliders. Far props in active ring: merge into coarse boxes or skip. Live tier only within 700 m. |
| **AI thinking spikes** | 30+ soldiers all run pathfinding and cover search on the same frame. | Stagger AI ticks (each soldier updates AI at 5–10 Hz, movement at full rate). Path requests capped per frame (e.g. 4). Cache paths. |
| **Nav grid refresh** | `NavMeshRuntime` casts thousands of rays at startup. | Build nav per sector lazily as it becomes Warm/Live. Reuse sector grid, add local A* patches for FOBs. |
| **Pathfinding grid size** | One global A* over a 6 km ring is too slow. | Per-sector nav grids + road graph for long moves. Long moves = road graph to sector entry, then local grid. Cap A* nodes per frame. |
| **Convoy tokens everywhere** | Tracking hundreds of entities individually. | Cold tier convoys are tokens on route edges. Only materialize as vehicles in Warm/Live. Max ~12 active tokens. |
| **Draw calls** | Many small props and soldiers. | Use `InstancedMesh` for trees, rocks, crates, sandbags. Share materials. Merge static structure meshes per site. |
| **Shadow cost** | Sun shadows over the active ring. | Shadow camera follows the player at a fixed radius. Far region props do not cast shadows. Existing shadow toggle stays. |
| **Memory on long play** | Loaded regions, meshes, textures keep growing. | Unload meshes/colliders outside the active ring. Cap built-region cache (LRU, e.g. 9 regions). |
| **Save size** | Journals, deltas and node stocks grow. | Sparse deltas, capped journal, aggregate old entries. Compact JSON keys. |
| **Campaign tick cost** | Factions loop over all sectors. | Campaign tick at 0.2 Hz. Order queue max 22 orders total. Dirty-flag sectors so unchanged ones skip. |

Target frame budget (60 fps, 16.6 ms): simulation 4 ms (`Streaming` ≤ 1.5 ms + build step ≤ 4 ms on build frames), AI 3 ms, rendering 8 ms. Profile with the existing `?debug=1` hook; add `window.__IRONVEIL__.perf` counters for streaming, AI and campaign tick times.
