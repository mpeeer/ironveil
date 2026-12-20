# IRONVEIL Expansion — 03 Tactical Combat Rules

This document covers the combat changes that turn the current build into a tactical, combined-arms game: wounds and triage, suppression, comms, stamina and load, squad orders, cover and flanking AI, and how the same rules resolve battles off-screen.

Design goals:

- Run-and-gun must be **worse** than coordination.
- Information (line of sight, radio contact, intel) is a resource.
- Every injury is a problem with a choice: fight on, treat, or evacuate.
- All numbers are in content JSON so designers can tune without code changes.

## 1. Ballistics and line of sight

Existing build: simulated projectiles with gravity drop, swept raycasts, penetration. Keep that. Add:

### 1.1 Hit model with zones

A shot resolves in two stages:

1. **Trajectory and cover:** swept raycast against physics. Thin cover can be penetrated with a penetration roll. Hard cover stops the round.
2. **Hit location** (only for characters, vehicles use modules):

```
zone roll = rng("combat") * 100
if aim == "head/center" and crosshair on upper body:
   bias toward torso/head
segment hit:
   head       3%   (bias weight 2x)
   torso     40%
   arms      24%   (left 12, right 12)
   legs      30%
   gear/hands 3%
```

Each zone has a `vitality` value and wound thresholds (see §2).

### 1.2 Accuracy model (combat, not just spread)

Effective hit chance = base weapon accuracy at range × shooter modifiers:

```
hitChance = weapon.accuracyAt(range)
          × stanceMod(shooter)
          × suppressionMod(shooter)      # §3
          × staminaMod(shooter)          # §4
          × injuryMod(shooter)           # §2
          × movementMod(shooter)
          × coverExposure(target)        # exposed fraction from raycast
          × visibilityMod(weather, light, optics)
```

- `weapon.accuracyAt(range)` is an interpolated curve stored per weapon in `weapons_ext.json`.
- Cover exposure = how much of the target's hit zone the ray can see. A soldier behind sandbags exposes the head and shoulders only.
- A moving target gets `targetMoveMod` (reduced hit chance) unless the shooter leads correctly (automatic for AI within its skill).
- Aim down sights and optics add range and precision; the existing ADS zoom stays.

### 1.3 Line of sight

- **Visual LOS** uses raycasts against physics and foliage. Foliage reduces detection range; it does not block bullets (bullets pass with a chance to hit leaves).
- **Detection range** per state: a stationary prone target in cover is hard to see; a sprinting target in the open is easy.
- **Night and weather** reduce visual range. Thermal/night optics restore it at the cost of a slot.
- AI does not share perfect vision. A spotting soldier shares a contact to squad mates only if in **comms contact** (§5) or within shout range (25 m).

## 2. Injury, wounds and triage

Replace the 4-state health model with a wound-based model. Health is still a 0..100 number for HUD and quick logic, but wounds carry the real effects.

### 2.1 Wound data

```json
{
  "id": "left_arm",
  "zoneVitality": { "light": 20, "serious": 40, "critical": 70 },
  "bleedRatePerMin": { "light": 1, "serious": 3, "critical": 6 },
  "effects": {
    "light": { "aim": 0.92, "reloadTime": 1.1 },
    "serious": { "aim": 0.7, "reloadTime": 1.6, "oneHanded": true },
    "critical": { "aim": 0.4, "unusable": true }
  }
}
```

Zones: `head`, `torso`, `left_arm`, `right_arm`, `left_leg`, `right_leg`.

Wound states: `none → light → serious → critical`.

Effects by zone:
- **Head:** light = blurred aim; serious = reduced awareness (slower detection, muffled audio); critical = unconscious/dead.
- **Torso:** light = pain, lower stamina; serious = heavy bleeding, can go unconscious; critical = dying.
- **Arms:** aim and reload penalties; serious arm disables two-handed weapons.
- **Legs:** speed penalty; serious leg = cannot sprint, prone-crawl only; critical = immobile, must be carried.

### 2.2 Bleeding and death

- Each wound with a bleed rate reduces health over time. Health ≥ 30: conscious. Health 1–29: `critical` (can crawl slowly, call for help, fade if untreated). Health ≤ 0: `dead`.
- A **tourniquet** stops limb bleeding in 8 s. A **medkit** (existing item) improves one wound by one state and stops its bleed in 12 s, but cannot fix head or torso serious wounds (those need an **aid station** or **hospital**).
- **Stamina** and **pain** reduce the speed of treatment.

### 2.3 Triage rules (player and AI use the same rules)

Priority when treating multiple casualties:
1. Uncontrolled bleeding on torso/limb (stop the bleed first).
2. Critical/immobile soldier (evacuate or stabilise).
3. Serious wound that blocks a role (e.g. gunner with disabled arm).
4. Light wounds.

AI squad medics follow the same priority. A downed friendly is marked on the HUD with a bleed timer when the player has line of sight or radio contact.

### 2.4 Vehicles

Vehicles already have hull health. Add module states (data-driven):
- `engine` (0 = immobile)
- `wheels/tracks` (0 = limping/immobile)
- `turret` (0 = cannot traverse/fire)
- `fuel_tank` (leak, burns on hit)
- `radio` (breaks comms for the crew)

Repair uses `parts` at a FOB or in the field with a slower field repair kit.

## 3. Suppression

Suppression is the core tactical pressure. It is a 0..1 meter per soldier.

Inputs:
- Near-miss rounds within `suppressRadius` (default 3 m of the round path, from the existing swept raycast). Each round adds `roundSuppress` scaled by caliber.
- Explosions within blast radius add a burst.
- Seeing a buddy die or get hit adds a burst.
- Heavy weapons (LMG, autocannon, grenade) add more.

Decay: `suppress -= decayRate * dt` (about 0.08/s) when no new stimuli.

```yaml
# content/combat.json (excerpt)
suppression:
  decayPerSec: 0.08
  nearMissRadiusM: 3.0
  byCaliber:
    "9mm": { perRound: 0.04, maxPerSec: 0.4 }
    "556": { perRound: 0.07, maxPerSec: 0.6 }
    "762": { perRound: 0.10, maxPerSec: 0.7 }
    "12.7": { perRound: 0.18, maxPerSec: 0.9 }
    "120mm": { perRound: 0.5, maxPerSec: 1.0 }
  effects:
    at: { 0.3: { aim: 0.9 }, 0.6: { aim: 0.7, move: 0.85, reload: 1.2 }, 0.85: { aim: 0.45, move: 0.7, forcedCover: true } }
```

Effects:
- **0.3+:** slight aim loss, AI seeks cover.
- **0.6+:** aim and move penalties, longer reload, AI holds cover and suppresses back.
- **0.85+:** AI pins (no flanking, only hunkers or retreats), player screen edge darkens and weapon sways (soft, readable feedback).
- Suppressed soldiers cannot aim properly through a scope, and their reload slows.

**Suppression is shared information:** if a squad is in comms contact, the whole element knows it is under effective fire (a "pinned" marker appears for the player's own squad).

## 4. Stamina and encumbrance

Existing build has stamina for sprint. Extend it with load.

- **Load (kg):** sum of weapon, ammo, grenades, medkits, armor, tools, backpack items.
- **Max load** per soldier is in content. Exceeding it slows the soldier and adds stamina drain.
- **Stamina** drains with sprint, carrying wounded, and heavy load. It recovers when moving slow or resting.
- **Effects:** low stamina lowers accuracy, increases sway, and slows reload and treatment.

```yaml
encumbrance:
  thresholdsKg: { light: 15, medium: 25, heavy: 35, overloaded: 45 }
  mods:
    light:      { move: 1.0,  staminaDrain: 1.0, aim: 1.0 }
    medium:     { move: 0.95, staminaDrain: 1.25, aim: 0.96 }
    heavy:      { move: 0.85, staminaDrain: 1.6,  aim: 0.9 }
    overloaded: { move: 0.7,  staminaDrain: 2.2,  aim: 0.8 }
  staminaMins: { sprint: 8, walk: 0, rest: 5 }   # seconds per full bar at light load
```

- Ammo is heavy: carrying 500 rounds has a cost. Resupply at a FOB/armory matters.
- Carrying a wounded soldier consumes a second person's stamina and halves speed. This makes casualty evacuation a real decision.

## 5. Comms constraints

Radios are a limited resource. Orders and intel depend on them.

### 5.1 Channels

| Link | Range | Requirement |
| --- | --- | --- |
| Shout / hand signals | 25 m line of sight | none |
| Squad radio | 500 m (terrain may block) | squad radio item |
| Long-range radio | 3 km with relay | base radio or radio mast |
| Satellite / HQ uplink | unlimited | base or uplink kit; can be jammed |
| Vehicle intercom | inside vehicle | working vehicle radio module |

- **Relays:** a friendly radio mast (or FOB radio module) extends long-range range through a chain. Without a relay, squads far from base lose contact.
- **Jamming:** enemy jammer sites (content object; sabotage target) reduce ranges in their sector by 60%.
- **Order delay:** squad orders sent by radio take `orderDelay` seconds (1–3 s live; in Warm/Cold tier, minutes). Voice orders within shout range are instant. The UI shows "order received" when the delay passes.
- **Intel sharing:** without comms contact, a spotted contact only exists for the spotting soldier's fire team. With comms it appears on the squad HUD and on the map for the player.

### 5.2 Player comms

- The player can always talk to soldiers within shout range.
- Squad orders (Q menu) are sent over squad radio and take effect after the delay.
- Contracts and updates arrive via the radio. If the player is out of contact, a contract update waits until contact returns, or a support asset (artillery/evac helicopter) cannot be called.
- Calling support assets (first slice: one artillery/smoke request) requires a long-range link or a radio-equipped squad mate in contact.

### 5.3 Comms state machine (per entity)

```
state InContact(entity, hub)
  on range exceeded or jammed: state = OutOfContact; lostSince = now
state OutOfContact
  only local shout range works
  buffer: last orders, last contact reports
  on contact re-established: flush buffer (drop orders older than orderTTL), state = InContact
```

## 6. Squad orders

Extend the existing `SquadOrder` (`follow | hold | move | engage`) to a command set with task state machines.

New orders:
- **Move to** (position or sector)
- **Hold** (position, facing, rules of engagement)
- **Assault** (a target position or unit; requires comms and ammo)
- **Suppress** (target area for N seconds)
- **Flank** (left or right of a target, using cover along a curved path)
- **Bound/overwatch** (leapfrog movement)
- **Treat wounded** (nearest casualty)
- **Evacuate** (carry to aid station or helipad)
- **Withdraw / break contact** (fall back to a rally point, use smoke)
- **Rules of engagement:** weapons free / hold fire / fire at will.

Each order is data:

```json
{
  "order": "flank",
  "side": "left",
  "targetRef": "contact_3",
  "rallyPoint": [-12, 6, 44],
  "ammoMin": 0.25,
  "abortIf": ["suppressed_above_0.85", "ammo_below_0.1", "no_contact_for_20s"]
}
```

### Order state machine (per soldier)

```
idle
  on receiveOrder(o): validate(o, capabilities, ammo, comms)
    if invalid: reject + radio reason
    else: state = moving / holding / assaulting / suppressing / treating / flanking
moving
  follow path to goal with cover preference
  on reach goal: state = holding; set facing and ROE
  on contact and ROE weaponsFree: state = fighting
  on newOrder: recompute
fighting
  pick cover via cover score (below)
  burst fire at best target, update suppression
  on suppressedHigh and order allows: state = retreating
  on target destroyed: state = holding (or next phase)
flanking
  phase 1: move to flank path point while overwatch pair suppresses
  phase 2: reach flank position, fire
  abort: return to state fighting / holding
treating
  move to casualty, apply treatment by priority
  abort: contact within 10m with ROE weaponsFree -> fighting
withdrawing
  move to rally, use smoke if available
  on reach rally or lost contact: state = holding
```

Order validation rules:
- `assault` needs at least 2 soldiers or a vehicle supporting, ammo > 20%, and not suppressed above 0.8.
- `flank` needs a base of fire (an overwatch element or the player suppressing).
- `evacuate` needs a casualty and a path to a medical point.

## 7. AI cover, flanking and combined arms

### 7.1 Cover scoring

Cover points are cached from nav rays (existing `NavMeshRuntime` cover points). Score each candidate cover point:

```
score =   1.0 * blocksLineTo(nearestThreat, point)       # main protection
        - 0.8 * exposedToOtherKnownThreats(point)
        + 0.6 * distanceToPosition(point, preferredSide)  # shorter is better
        - 0.5 * distanceToThreat(point) / dangerRadius    # not too close
        + 0.5 * flankPotential(point, target)             # can see target from side
        + 0.4 * nearSquadMate(point)                      # stay with element
        - 1.0 * alreadyOccupied(point)
```

- Re-evaluate cover when the threat changes or every 3–5 seconds.
- A soldier in cover **leans out** (hit zone exposure) to fire, then ducks. Firing time grows with suppression.
- Cover that gets destroyed (crates, barrels) forces a re-pick.

### 7.2 Flanking behavior

```
planFlank(squad, target):
  base = closest cover point to target with good line to target and low flankPotential
  for each side in [left, right]:
    flankPos = point 30–60° off target axis, 40–80 m from target, with cover, with path from current pos
    risk = pathExposure(flankPos) + enemyCoverLookingAt(flankPos)
  pick side with lower risk
  assign 1–2 soldiers as flankers, rest as base of fire
  flankers move cover-to-cover: [cover1, cover2, ... flankPos]
  base suppresses target while flankers move; base holds fire when flankers cross the line
```

Coordination markers:
- AI calls "moving", "suppressing", "flanking left" over radio (existing radio call-outs expanded). The player sees squad status icons (moving, holding, pinned, treating, down).

### 7.3 Combined arms

- **Infantry + armor:** APCs and tanks push only with infantry screening; blind vehicles near buildings are vulnerable to close assault (existing grenades and rockets can damage hulls). Vehicle gunner suppression lets infantry flank.
- **Overwatch:** a marksman/player scoped overwatch counts as base of fire if in comms contact.
- **Counter-play:** AT weapons (one launcher in the first slice) make vehicles respect cover; smoke blocks LOS for both sides.
- **AI vehicle crews:** in Warm/Cold tier vehicles are tokens with role: `assault`, `escort`, `supply`, `patrol`. They follow waypoints on the road graph and fight with the abstract model.

## 8. Abstract combat (Warm/Cold tiers)

When units fight off-screen, use a fast expected-value model that matches the Live rules:

```
resolveRound(attacker, defender, dt):
  # per side: effectiveStrength = sum over units of
  #   count * quality * ammoFactor * medFactor * supplyFactor * moraleFactor * terrainFactor * suppressionFactor
  # one exchange:
  aEff = effectiveStrength(attacker, defender)
  dEff = effectiveStrength(defender, attacker)
  aLoss = k * dt * dEff / (dEff + aEff) * vulnerability(attacker, defender)
  dLoss = k * dt * aEff / (aEff + dEff) * vulnerability(defender, attacker)
  applyLosses(attacker, aLoss); applyLosses(defender, dLoss)
  drainAmmoAndMeds(attacker, defender)
  if aEff or dEff collapses: end battle, set control, write journal
```

- `k` and `vulnerability` are content constants calibrated so a 12-vs-6 fight takes about the same real time and causes similar casualties as a live fight.
- Deterministic with the `sector:<id>` RNG stream. No extra draws on tier change.
- Results show in the journal and on the map: "Cinder took Duskwatch:4,2 (lost 3, Halcyon lost 1)".

### LOD calibration test

A debug command (`window.__IRONVEIL__.simulateBattle`) runs the same force compositions at Live and Abstract and logs casualty counts. Tune `k` until the difference is within ±15%.
