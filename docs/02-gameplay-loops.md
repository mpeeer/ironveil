# IRONVEIL Expansion — 02 Core Gameplay Loops

This document defines the player-facing loops: recon to strike, FOB construction, convoy ambush and escort, contract generation, and the living campaign that ties them together.

## 1. The main loop

```
              ┌─────────────┐
              │  Contract   │◄─────────── campaign consequences
              │   board     │
              └──────┬──────┘
                     │ accept
              ┌──────▼──────┐     no intel enough → recon first
              │   Recon     │◄─────────────┐
              │ (intel up)  │              │
              └──────┬──────┘              │
                     │ target located       │
              ┌──────▼──────┐              │
              │   Plan      │  pick route, │
              │ (map, FOB)  │  loadout,    │
              └──────┬──────┘  squad orders│
                     │                     │
              ┌──────▼──────┐              │
              │   Strike    │  raid, ambush,│
              │             │  capture, FOB │
              └──────┬──────┘  defense      │
                     │ report back           │
              ┌──────▼──────┐              │
              │  Resolve    │  rewards, loot,│
              │             │  loyalty shift,│
              └──────┬──────┘  enemy reaction│
                     └───────────────────────┘
```

Every step changes persistent state. Nothing resets between contracts.

### Loop timing goal

- A quick raid: 8–15 minutes.
- A full recon-then-strike operation: 25–40 minutes.
- A sector capture: several operations across 1–2 in-game days.
- Campaign day = 24 real minutes (existing `DAY_SECONDS = 2400`).

## 2. Recon and intel

**Intel** is a per-faction, per-sector number 0..100. It answers: "how much does faction X know about what is in this sector?"

Sources of intel for the player:
- **Direct sight:** seeing a site or unit from within visual range grants intel for that sector. Binoculars and marksman scopes increase the gain rate with distance.
- **Patrol contact:** surviving a contact and escaping reports the enemy strength.
- **Towns:** loyalty above 50 makes a town report enemy movements daily.
- **Captured documents / radios:** loot from raids grants a burst of intel for neighbouring sectors.
- **Drones or aircraft (later):** continuous scanning on a timer.

Decay: intel drops by `decayPerHour` (content value, default 2) when the sector is unobserved. Enemy activity (new garrison, new convoy) subtracts more.

Intel bands and what they show on the tactical map:

| Intel | On map | Contract use |
| --- | --- | --- |
| 0–19 | Terrain and roads only | Contracts needing this sector are hidden or greyed out |
| 20–39 | Known sites (depots, towns) | Basic contracts offered |
| 40–59 | Garrison count, patrol coverage | Convoy ambushes offered |
| 60–79 | Garrison quality, patrol routes, node stock | High-value contracts, precise FOB target data |
| 80–100 | Live positions of units and convoys in the sector | Time-critical ambush windows |

Intel is **asymmetric**: enemy factions have their own intel on the player. High enemy intel means they send counter-raids and convoys reroute away from player hotspots.

## 3. Recon-to-strike state machine

```
state Idle
  on contractAccepted(c): state = Recon; target = c.targets; intelNeeded = c.requirements.minIntel

state Recon
  every 2s:
    gain = IntelSystem.observe(playerPos, view, c.targets)
    if sectorIntel(target) >= intelNeeded: state = Ready
  on playerCancel: state = Idle (contract stays offered, small time cost)
  on windowExpired: state = Failed

state Ready
  on playerMovesNear(target, 600m): state = Strike
  on playerUsesMap/Plan: stay Ready, show route, FOB options
  on window almost over (< 10% time): warn

state Strike
  track mission objectives (existing MissionManager kinds + new ones)
  on allObjectivesDone: state = Resolve
  on playerKilled or squadWiped: state = Failed
  on playerRetreats > 900m for 60s: state = Failed (or Aborted, contract-specific)

state Resolve
  apply rewards + consequences
  append journal entries (raid, sabotage, collateral, kills)
  update loyalty, sector control, faction response orders
  state = Idle
```

Pseudocode for contract expiry and target checks (runs in `CampaignDirector` at campaign tick):

```
for c in contracts where c.state in (offered, accepted, active):
   if campaignDay > c.window.endDay:
      if c.state == active and c.progress >= c.partialCredit: c.state = complete
      else: c.state = expired
      applyConsequences(c, c.state)
```

**Design rule:** failing a contract is not a reload loop. It moves the campaign forward. The enemy gains, loyalty drops, and a new contract may appear to fix it.

## 4. FOB construction

A **Forward Operating Base** is a player-built hub that turns travel distance into a supply footprint. It is the main way the player projects power away from the home depot.

### Siting

- FOB sites are pre-placed in `sectors.json` (`fob_site` entries). Each is flat enough for construction and near a road.
- Capturing a sector with `controlStrength > 0.5` and no enemy garrison near a FOB site unlocks the site for building.
- A FOB needs a supply route to a friendly depot. `SupplyGraph` validates that a path exists (no blocked edges, no fully enemy-held chokepoint). If no route exists, the site is "isolated" and cannot receive supplies.

### Build steps

A FOB starts as a **survey stake**. Each module is built in order. The player must stand near the site and hold `E` while the site has the needed supplies and a builder (player engineer kit or a squad member with engineer role).

| Module | Cost (parts / fuel / ammo / meds) | Time | Effect |
| --- | --- | --- | --- |
| Survey stake | free | instant | Marks site, enables delivery |
| Helipad | 30 parts, 10 fuel | 60 s | Air resupply and casualty evacuation |
| Supply cache | 15 parts | 45 s | Stores 120 supply points, unlocks local restock |
| Radio mast | 20 parts, 15 fuel | 40 s | Comms relay for squads and contracts in 2 sectors |
| Armory | 40 parts, 20 ammo | 90 s | Resupply ammo and grenades within 200 m |
| Aid station | 25 parts, 20 meds | 75 s | Heals wounds, treats bleeding, stabilises critical |
| Fuel tank | 30 parts | 60 s | Stores 100 fuel, extends vehicle range |
| Barracks | 35 parts, 10 meds | 90 s | Increases squad cap by 2, spawns replacements over time |
| Defenses (tier) | 20 parts each | 40 s | Sandbag ring, MG nest, later AA |

Rules:
- Each built module raises the FOB's **value** and **visibility**. Faction AI sees the FOB via its own intel and may send a capture order.
- Upkeep per in-game hour: a small fuel and meds drain per module. If upkeep is not met, modules go offline in reverse build order (newest first) until upkeep fits.
- The FOB is a supply node. Convoys from friendly depots deliver to it on the road graph.
- The FOB can be attacked. Losing it destroys or damages modules, refunds nothing, and hurts loyalty in nearby sectors if the player did not defend it.

### FOB state machine

```
state Unbuilt
  on interact(build survey): state = Building; module = "supply_cache"

state Building
  requires: player near + hasBuilder + site stock >= cost
  hold E advances progress by dt / buildTime
  on module complete: modules.push(module); deduct stock; next module planned
  on player leaves: pause progress (keeps progress)
  on attacked: state = UnderAttack

state Active
  every campaign tick:
     upkeepOk = SupplyGraph.drainUpkeep(this)
     if not upkeepOk: degradeModules()
  on damage > 70%: state = Damaged
  on module build requested: validateOrder -> Building

state Damaged
  modules offline until repaired with parts and time
  on repaired: state = Active

state Destroyed
  removes supply node and relay
  journal: fob_lost
  sector loyalty -= 8
```

**Performance note:** a FOB only exists as a list of `{module, health, progress}` in the save. Its meshes and colliders build when the player enters the sector (same streaming path as other sites).

## 5. Convoy economy

Convoys are the physical link between supply nodes. They are the target of ambush contracts and the subject of escort contracts.

### Convoy definition

```json
{
  "id": "conv_12",
  "owner": "cinder",
  "manifest": { "fuel": 60, "ammo": 80, "meds": 10 },
  "routeId": "route_k7_front",
  "origin": "depot_k7",
  "destination": "fob_cinder_2",
  "speedKph": 32,
  "progress": 0.34,
  "escort": { "soldiers": 6, "vehicles": ["ltv", "truck"] },
  "morale": 0.7,
  "state": "moving"
}
```

Convoy states: `forming → moving → halted (contact) → arrived | destroyed | scattered`.

### Dispatch rules

At each supply tick (`SupplyGraph`):

1. For each destination node below its desired stock, compute deficit per resource.
2. Check origin depots with surplus. Build a dispatch table.
3. If there is a valid route and enough escorts, create a convoy with manifest, then deduct stock at origin.
4. Pick route by **cost**: `travelTime + threat * riskWeight + roadQualityPenalty`. Risk weight comes from `content/convoys.json`.
5. Escort size = base escorts (from manifest value) + threat bonus. If escorts are not available, convoy waits, or leaves unescorted at higher risk.

### Route risk

`threat[owner]` on an edge is set by:
- Player sightings and attacks (raises threat where the player is active).
- Enemy intel on player positions.
- Past ambushes on that edge (decays over a day).
- Nearby unrest in sectors the edge crosses.

The enemy does not cheat with perfect knowledge. It uses its own intel.

### Ambush rules (player attacks a convoy)

When the player opens fire on or is spotted by a convoy:

- The convoy enters `halted (contact)`.
- The lead and rear vehicles stop; trucks try to turn around only if the road allows it. On a narrow road, escaping vehicles must push through.
- Escort AI uses defensive roles: nearest squad dismounts and takes cover, one element stays with the trucks, MG gunner suppresses player muzzle flashes.
- Attackers get a bonus if they **ambush from cover** (first 5 seconds: defenders have slower reaction time).
- Trucks that take engine damage stop and become lootable caches.
- If the player destroys the cargo or captures it, the manifest transfers: a fraction is loot (scavenged), a fraction is lost/denied to the enemy.

Resolution:

```
on ambushStart(convoy, attackerPos):
  convoy.state = "halted"
  if convoyTier == Cold: promote to Live or resolveAbstract(convoy)
  alertFaction(convoy.owner, attackerPos, sector)

on convoyDestroyed:
  for each resource in manifest:
    lost[res] = manifest[res] * lossRate[res]     # e.g. fuel burns, ammo scatters
    denied[res] = manifest[res] - lost[res]
  enemy supply stock -= denied (already deducted at origin)
  journal: convoy_ambushed (magnitude = value(denied))
  applyLoyalty(sector, delta = -2 if collateral, +3 if attacking enemy of civilians)
  raiseThreat(route, owner, +0.4, decays over 8 hours)
  faction order: "reinforce_route" or "reroute" (by priority)
```

### Escort contract (player protects a convoy)

- The player accepts a contract to escort a friendly or merchant convoy from origin to destination.
- Convoy token follows the route. In Live tier it spawns as trucks and escort vehicles, and the player can drive or ride with it.
- Ambush chance along an edge = `threat * lengthFactor`. Roll at edge entry (seeded stream `convoy`).
- On ambush: hostile raiders spawn at the strongest ambush site on that edge, in cover. The convoy stops.
- Success: convoy arrives with at least 50% cargo → full reward.
- Partial: arrives with some cargo → scaled reward.
- Failure: cargo lost → contract failed, owner faction loses standing.

At Warm/Cold tier the ambush resolves with the same expected-value formula as a live fight (see doc 03 §7). The player can still see the result on the map and in the journal.

### Supply denial effect

Denied resources have a direct campaign effect:
- Enemy FOBs with empty stocks go offline.
- Enemy garrisons get lower ammo and meds, which lowers their combat stats in Warm/Cold combat.
- Faction AI responds: more escorts, reroute, or launch a raid on the player's depots.

## 6. Dynamic contract generation

Contracts come from templates in `content/contracts.json`. The `ContractBoard` selects eligible templates and fills in targets from live campaign state.

### Template schema

```json
{
  "id": "ambush_convoy",
  "title": "Interdict {convoy.label}",
  "briefTemplates": [
    "A {owner.name} convoy leaves {origin.name} and heads for {destination.name}.",
    "Reports put a {owner.name} supply run on {route.name} near {sector.name}."
  ],
  "issuer": "halcyon",
  "objective": {
    "kind": "ambush_convoy",
    "targetRef": "convoy",
    "winCondition": { "cargoDeniedPct": 50 }
  },
  "windowHours": [6, 12],
  "requirements": { "minIntel": 40, "sectorControl": "not_issuer", "convoyExists": true },
  "weight": {
    "base": 10,
    "byIntel": 0.15,
    "byUnrest": 0.08,
    "byFactionPressure": 0.2
  },
  "rewards": { "supply": { "ammo": 60, "fuel": 30 }, "standing": { "halcyon": 4 } },
  "consequences": { "complete": [], "fail": [] }
}
```

Template kinds for the first pass:

| Kind | Player goal | Target refs |
| --- | --- | --- |
| `recon_sector` | Observe and report | sector |
| `ambush_convoy` | Destroy or deny a convoy | convoy token |
| `escort_convoy` | Protect a friendly convoy | convoy token |
| `raid_node` | Destroy or disable a depot/source | supply node |
| `capture_sector` | Take control of a sector | sector |
| `eliminate_leader` | Kill a garrison leader unit | unit |
| `build_fob` | Build a named module at a site | fob site |
| `defend_fob` | Hold a friendly FOB against an attack | fob |
| `sabotage` | Plant charges on a structure without detection | site |
| `resupply_run` | Deliver a manifest from depot to FOB | route + nodes |

### Generation algorithm

Runs once per campaign tick for the player's faction (`issuer = halcyon`) and once per tick for rival factions (visible as "intercepted orders" when intel is high).

```
generateContracts(faction):
  candidates = []
  for tpl in templates:
    if not requirementsMet(tpl, faction): continue
    targets = findTargets(tpl.targetRef, faction)   # from sector/node/convoy/unit state
    for target in targets:
      if alreadyHasActiveContract(tpl.id, target.id): continue
      score = tpl.weight.base
            + tpl.weight.byIntel * intel(target.sector)
            + tpl.weight.byUnrest * unrest(target.sector)
            + tpl.weight.byFactionPressure * pressure(target)
            + rng("contract", day) * jitter
      candidates.push({ tpl, target, score })
  sort candidates descending
  cap at maxOffered (default 3 for player, 3 per rival)
  expire old unaccepted offers after offerHours
  fill title/brief from templates with target names
  pick window start = next convoy departure or now + 1-3 h
```

### Anti-repetition rules

- Never offer two active contracts with the same target.
- Time-gate: a template completes and goes on cooldown (`cooldownHours` in content).
- Weight down templates the player just finished (last 3 completed contracts).
- Escalation: if the player keeps hitting one faction, offer contracts that exploit it (e.g. their reroute creates a new convoy on a different route).

### Intel-driven offers

- A contract with `minIntel: 40` shows as "Requires recon" until the sector meets that intel. Accepting it sets the Recon state (doc §3).
- Intel gained during recon can reveal a second target: a "bonus objective" (e.g. the escort vehicle or a nearby cache).

## 7. Living campaign: the director

The `CampaignDirector` runs the war for factions that are not the player. The player's faction does not get an autonomous AI (the player is the decision maker for Halcyon) except for background logistics and garrison refill.

### Faction model

```json
{
  "id": "cinder",
  "name": "Cinder Front",
  "doctrine": "attrition",
  "aggression": 0.7,
  "logisticsWeight": 0.8,
  "resources": { "fuel": 300, "ammo": 400, "meds": 80, "parts": 150, "replacements": 30 },
  "relations": { "halcyon": -1.0, "saltworks": 0.2 },
  "goals": ["hold_supply_corridor", "push_west"]
}
```

Factions: `halcyon` (player), `cinder`, `saltworks`, `civilian` (not controllable). Add new factions as records.

### Director loop (0.2 Hz campaign tick)

```
tick(faction):
  updateIntel(faction)                    # decay, sensors, reports
  updateSupply(faction)                   # production, upkeep, call SupplyGraph
  cleanOrders(faction)                    # done/failed/aborted
  if activeOrders < maxOrders:
    order = chooseOrder(faction)          # scoring below
    if order: enqueue(order)
  advanceOrders(faction, dt)
```

### Order selection (score by utility)

```
score(orderType, sector, faction):
  base = weights[orderType]
  + aggression * offensiveBonus(orderType)
  + logisticsWeight * supplyNeed(orderType, sector)
  + strategicValue(sector)             # node value, road control, town loyalty
  - enemyStrength(sector)              # if attack
  + opportunity(sector)                # undefended, low alert, player far away
  + relationBonus                       # e.g. raid faction with bad relations
  - cost(faction, orderType)            # resources, units
```

Candidate order types:
- **advance / capture:** move troops to a weaker neighbouring sector. Needs fuel and ammo from a depot.
- **defend / reinforce:** raise garrison when a sector is threatened by player activity or rival advance.
- **resupply:** send convoy (this is how stock moves). Needs a convoy.
- **raid_convoy:** attack enemy supply route (may hit the player's convoys).
- **patrol:** lower player intel gain in that sector for a while.
- **build:** build or repair a node/FOB when it helps logistics.
- **withdraw:** pull back from a cut-off or overextended sector.
- **recruit:** convert resources to replacements in a town with enough control.

### Order execution

- **Strategic movement** moves garrison counts along the road graph. Travel takes hours; the sector shows a small arrow on the map if the player has intel.
- **Battle for a sector (no player present):** compare attacker and defender strength with the Lanchester-lite model (doc 03 §7). Apply losses, consume ammo/meds, change control, add a journal entry.
- **Player-present battle:** the same order arrives as Live units. The player's actions decide the result; the order completes based on observed outcome.
- **Interception:** if the player attacks the moving force or its convoy, the order loses allocated resources and may fail.

### Player action effects on the campaign

| Player action | Persists as | Effect |
| --- | --- | --- |
| Sabotage node | node `operational=false`, journal `sabotage` | Production stops; faction spends `parts` to repair; supply deficit spreads to its front. |
| Destroy convoy | journal `convoy_ambushed` | Denies resources; faction sends escorts or reroutes; threat on route rises. |
| Capture sector | sector `control`, `controlStrength` | Unlocks FOB sites and contracts; enemy gets a counter-attack order. |
| Kill garrison | sector `garrison` (when abstract) | Opens an attack window for other factions. |
| Collateral damage (civilian deaths, destroyed town props) | journal `collateral`, `loyalty` down | Towns stop giving intel; recruit rate drops; town may tip to the rival faction. |
| Protect convoy / town | journal `protected`, `loyalty` up | Towns give intel and replacements; cheaper recruits. |
| Destroy anti-player propaganda unit or capture leader | standing up | Faction's minor factions get harder to call for aid. |

### Civilian loyalty

Per sector 0..100. Updates:

```
loyalty += sum(journal entries in sector over last day, weighted by recency)
loyalty clamps 0..100
```

| Band | Behaviour |
| --- | --- |
| 0–25 | Hostile. Towns share intel with rivals, refuse recruits, may reveal player FOB positions. |
| 26–50 | Wary. No aid. Contracts from that area are rarer. |
| 51–75 | Friendly. Town reports enemy movers daily; small recruit chance. |
| 76–100 | Loyal. Intel faster, replacements available, cheaper FOB supply, safehouse rest/heal. |

Collateral rule: any civilian death or town property destroyed lowers loyalty in that sector by `collateralPenalty` (content value, default 8). This is a design choice: the game rewards precision.

**Design rule for consequence clarity:** every contract result screen and major journal event shows the concrete effect ("Loyalty in Duskwatch:3,5 −8", "Cinder ammo −80"). No hidden math.

### Save points and pause

- Strategy layer runs only while the game is unpaused. Pausing the game pauses the campaign clock.
- The map opens with the simulation paused (existing rule). That is where the player sees strategic movement and convoy positions within intel limits.

## 8. First-slice content targets

- 3 factions + civilians.
- 1 region (existing valley) with 2 × 2 sectors or the current map as 1 sector + 2 neighbouring sectors on a temp tile.
- 2 depots, 1 source, 1 town, 2 FOB sites.
- 4 convoy routes.
- 10 contract templates (the table in §6).
- 1 FOB module set (helipad, supply cache, armory, aid station).
- 3 orders per faction max.
