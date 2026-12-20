# IRONVEIL — Operation Ironveil

A browser-playable tactical first-person shooter with a three-mission story campaign. Built with Three.js and Vite. All terrain, models, textures and audio are generated in code; there are no external game assets.

## Run it

```bash
npm install
npm run dev
```

Open the printed local URL (default `http://localhost:5173`) in Chrome, Edge or Firefox on desktop. For a production bundle:

```bash
npm run build
npm run preview
```

A mouse and keyboard are required. Click **BEGIN OPERATION** and allow pointer lock to take control.

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` | Move |
| `Shift` | Sprint (drains stamina) |
| `C` / `Z` | Toggle crouch / prone |
| `Space` | Jump |
| Mouse | Look |
| Left mouse | Fire |
| Right mouse | Aim down sights |
| `R` | Reload |
| `B` | Toggle M4A1 fire mode |
| `1` `2` `3` / wheel / `Q` | M4A1 carbine / MK14 EBR marksman rifle / M17 pistol |
| `G` | Fragmentation grenade |
| `H` | Medkit (+55 health) |
| `E` (hold) | Interact: secure intel, plant charges |
| `F` | Order Mako to follow / hold position |
| `Esc` | Pause and release the mouse |

## Campaign

1. **COLD OPEN — BORDER RUN**: advance on Duskwatch checkpoint, eliminate the garrison, recover the intel from the command post, then break contact and reach the LZ while a QRF closes in.
2. **DEAD AIR — RELAY RIDGE**: clear the relay station, plant charges on three relay nodes, get clear of the tower before detonation, and exfil to the western LZ.
3. **LAST LIGHT — THE FOUNDRY**: breach the foundry, eliminate Colonel Volkov, then hold the landing zone for 40 seconds against two QRF waves until extraction.

Progress, best scores and settings are saved in the browser's local storage. There are no checkpoints: if Hunter dies, the operation restarts. Each mission opens with a briefing, tactical map and sitrep. Mako (CPL. Torres) follows you as an attached marksman and can be ordered to hold position.

## Mil-sim style systems

- Physical projectile ballistics with travel time and drop; no hitscan.
- Breathing/stance sway, ADS zoom (the MK14 has an 8× scope overlay), recoil, bloom and stance-based accuracy.
- Magazine management with reserve ammo and timed reloads; no ammo crates.
- Stamina-limited sprinting, crouch/prone silhouettes and slower enemy detection when low.
- Sound propagation: gunfire alerts nearby hostiles, who push your last known position.
- Line-of-sight and bullet-cover checks against structures, vehicles, HESCO and containers.
- HUD with compass, TAC-MAP with revealed hostiles, objective markers, radio chatter, hit markers, damage direction arcs and low-health effects.
- Three difficulty presets (Recruit / Regular / Veteran), adjustable sensitivity, FOV, volume, invert-Y and HUD motion.

## Debug

Add `?debug=1` to the URL to skip pointer lock and expose the game instance as `window.__IRONVEIL__` for debugging.
