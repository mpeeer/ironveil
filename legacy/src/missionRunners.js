import * as THREE from 'three';
import { BaseMission } from './missionBase.js';

class MissionOne extends BaseMission {
  start() {
    const g = this.game;
    const Y = this.world.y0;
    const defs = [
      { x: 3, z: 15, facing: 0, stationary: true },
      { x: -4.5, z: 13.5, facing: 0.2, stationary: true },
      { x: -8, z: 6, patrol: [[-8, 6], [8, 6], [10, 0], [-6, -1]] },
      { x: -12.6, z: -6.6, facing: 0.5, stationary: true },
      { x: -7.3, z: -9.2, facing: -0.5, stationary: true },
      { x: 11, z: -3.3, facing: 0.2, patrol: [[11, -3.3], [16, -2.5], [16, 3.5], [9.5, 3.5]] },
      { x: -21, z: 16, facing: 0.1, stationary: true },
      { x: 17.5, z: -15.5, facing: -0.3, stationary: true },
      { x: 17, z: 7.5, facing: 0.3, stationary: true },
      { x: -18, z: -4, patrol: [[-18, -4], [-22, 3], [-15, 11], [-5, 7]] },
      { x: 5, z: 19, facing: 0, stationary: true },
    ];
    for (const d of defs) this.spawn(d);
    this.phase = 0;
    this.setObjective('Advance to Duskwatch checkpoint', 0, [this.marker(0, 31, 'OBJ', 'objective', 4.2)], 'MOVE NORTH TO THE GATE', { x: 0, z: 28 });
    this.radioAfter(3.2, 'OVERWATCH', 'Reaper 2-1, Duskwatch is two hundred metres ahead. Black Meridian has the gate covered. Stay low and use the road for now.', 5.6);
    this.radioAfter(10.5, 'OVERWATCH', 'Thermals show a full garrison and at least one QRF on standby. Mako has your back. Nobody walks home until that intel is in hand.', 5.8);
    this.radioAfter(18.5, 'MAKO', 'I have the long gun. You take point, Hunter. I will call out what I see.', 4.4);
  }

  tick() {
    const g = this.game;
    const p = this.player;
    const L = this.world.layout;
    const Y = this.world.y0;
    if (this.phase === 0) {
      if (Math.hypot(p.pos.x - L.gate[0], p.pos.z - L.gate[1]) < 14) {
        this.phase = 1;
        g.ui.banner('CONTACT');
        this.say('OVERWATCH', 'Contact front! Clear that outpost. Watch the towers and the command post.', 5.2);
        this.setObjective('Eliminate the Black Meridian garrison', 1, [this.markerAt(0, Y + 7.0, 3, 'OBJ', 'target')], '', { x: 0, z: 3 });
      }
    } else if (this.phase === 1) {
      const alive = this.aliveCount();
      this.setExtra(`${alive} HOSTILE${alive === 1 ? '' : 'S'} REMAINING`);
      if (alive === 0) this.beginIntel();
    } else if (this.phase === 3) {
      if (Math.hypot(p.pos.x - L.lz[0], p.pos.z - L.lz[1]) < 10) {
        this.done = true;
        this.clearTimer();
        g.completeMission();
      }
    }
  }

  beginIntel() {
    const g = this.game;
    const Y = this.world.y0;
    const I = this.world.layout.cpIntel;
    this.phase = 2;
    this.say('OVERWATCH', 'Station is quiet. Find the command post — the terminal is on a desk inside. Pull the intel before their network scrubs it.', 5.8);
    this.setObjective('Recover the intel from the command post', 2, [this.markerAt(I.x, Y + 4.9, I.z, 'I', 'intel')], 'HOLD [E] TO SECURE INTEL', { x: I.x, z: I.z });
    this.addInteract({ x: I.x, z: I.z, duration: 1.2, label: 'TO SECURE INTEL', onComplete: () => this.secureIntel() });
  }

  secureIntel() {
    const g = this.game;
    const p = this.player;
    this.phase = 3;
    g.audio.pickup();
    g.ui.banner('INTEL SECURED');
    for (const [x, z] of [[-3, -27], [3.5, -28], [-7.5, -25.5], [7.5, -25.5]]) {
      const e = this.spawn({ x, z, facing: 0 });
      e.alert(p.pos, false);
      e.lastKnown.copy(p.pos);
      e.reveal = 5;
    }
    this.say('OVERWATCH', 'QRF rolling in from the north! They know you are inside. Get out through the gate and reach the southern LZ — green smoke is up.', 6.2);
    const lz = this.world.layout.lz;
    this.world.makeBeacon(lz[0], lz[1], 0x6fe08f);
    this.setObjective('Break contact and reach the extraction LZ', 3, [this.marker(lz[0], lz[1], 'LZ', 'lz', 3.8)], 'GREEN SMOKE MARKED', { x: lz[0], z: lz[1] });
  }
}

class MissionTwo extends BaseMission {
  start() {
    const g = this.game;
    const defs = [
      { x: 2.6, z: 18.1, facing: 0, stationary: true },
      { x: -3.2, z: 17.8, facing: 0.15, stationary: true },
      { x: 7, z: 8, patrol: [[7, 8], [-7, 6], [-9, -3.2], [3, 3]] },
      { x: -3.6, z: -3.2, facing: 0.4, stationary: true },
      { x: 3.8, z: -3.3, facing: -0.3, stationary: true },
      { x: -9.3, z: 1.8, facing: 0.6, stationary: true },
      { x: 9.4, z: 1.6, facing: -0.5, stationary: true },
      { x: -12.6, z: -12.8, facing: 0.8, stationary: true },
      { x: 12.5, z: -12.5, facing: 0.2, patrol: [[12.5, -12.5], [15.4, -9.5], [12, -4.6]] },
      { x: 16.3, z: 8.2, facing: 1.4, stationary: true },
      { x: -8, z: -17.4, patrol: [[-8, -17.4], [8, -18.4]] },
      { x: 0, z: 12.3, facing: 0, stationary: true },
    ];
    for (const d of defs) this.spawn(d);
    this.planted = 0;
    this.fuse = 0;
    this.phase = 0;
    this.termMarkers = [];
    this.setObjective('Advance to Relay Ridge', 0, [this.marker(0, 31, 'OBJ', 'objective', 4.2)], 'MOVE NORTH TO THE STATION', { x: 0, z: 29 });
    this.radioAfter(3.0, 'OVERWATCH', "Relay Ridge is Black Meridian's eyes and ears in the valley. Nothing gets said without passing through that mast.", 5.8);
    this.radioAfter(10.0, 'OVERWATCH', 'Three relay nodes feed the mast. We need charges on all three. Get close, hold E, and do not let them catch you standing still.', 5.8);
    this.radioAfter(17.5, 'MAKO', 'Overcast is keeping their snipers honest. I will watch the tower while you work.', 4.2);
  }

  tick(dt) {
    const g = this.game;
    const p = this.player;
    const L = this.world.layout;
    if (this.phase === 0) {
      if (Math.hypot(p.pos.x - L.gate[0], p.pos.z - L.gate[1]) < 14) {
        this.phase = 1;
        g.ui.banner('RELAY RIDGE');
        this.say('OVERWATCH', 'Station is alert. Clear the yard before you touch those consoles.', 4.8);
        this.setObjective('Clear the relay station', 1, [this.markerAt(0, this.world.y0 + 7.0, -6, 'OBJ', 'target')], '', { x: 0, z: -2 });
      }
    } else if (this.phase === 1) {
      const alive = this.aliveCount();
      this.setExtra(`${alive} HOSTILE${alive === 1 ? '' : 'S'} REMAINING`);
      if (alive === 0) this.beginCharges();
    } else if (this.phase === 3) {
      this.fuse -= dt;
      this.setTimer('DETONATION', this.fuse, true);
      if (this.fuse <= 0) this.detonate();
    } else if (this.phase === 4) {
      if (Math.hypot(p.pos.x - L.exfil[0], p.pos.z - L.exfil[1]) < 10) {
        this.done = true;
        this.clearTimer();
        g.completeMission();
      }
    }
  }

  beginCharges() {
    const g = this.game;
    const Y = this.world.y0;
    const terms = this.world.layout.terminals;
    this.phase = 2;
    this.planted = 0;
    this.say('OVERWATCH', 'Ridge is quiet. Get charges on those three nodes. Hold E at each console until the charge arms.', 5.4);
    this.termMarkers = terms.map((t, i) => {
      const m = this.markerAt(t.x, Y + 2.5, t.z, String(i + 1), 'charge');
      m.done = false;
      return m;
    });
    this.refreshChargeObjective();
    for (let i = 0; i < terms.length; i++) {
      const term = terms[i];
      this.addInteract({ x: term.x, z: term.z, duration: 2.2, label: `TO PLANT CHARGE // NODE 0${i + 1}`, onComplete: () => this.plantCharge(i) });
    }
  }

  refreshChargeObjective() {
    const rem = this.termMarkers.filter((m) => !m.done);
    this.setObjective('Plant charges on three relay nodes', 2, rem.map((m) => ({ ...m })), `${3 - this.planted} OF 3 NODES REMAINING`, { x: rem[0].x, z: rem[0].z });
  }

  plantCharge(i) {
    const g = this.game;
    const term = this.world.layout.terminals[i];
    term.screenMat.map = this.world.tex.screenArmed;
    term.screenMat.needsUpdate = true;
    term.led.material.color.setHex(0xffb347);
    this.planted++;
    this.termMarkers[i].done = true;
    g.audio.beep(880, 0.07, 0.07);
    g.audio.beep(1180, 0.09, 0.07, 0.09);
    g.ui.toast(`CHARGE ARMED // NODE 0${i + 1}`);
    if (this.planted >= 3) {
      this.startFuse();
    } else {
      this.refreshChargeObjective();
      if (this.planted === 1) this.say('OVERWATCH', 'One charge armed. Two to go — keep moving.', 3.4);
      if (this.planted === 2) this.say('OVERWATCH', 'Two armed. Last node, Hunter. Make it count.', 3.4);
    }
  }

  startFuse() {
    this.phase = 3;
    this.clearInteracts();
    this.fuse = 5.0;
    this.game.ui.banner('CHARGES ARMED');
    this.say('OVERWATCH', 'Charges armed! Five seconds — get clear of the tower, NOW!', 4.4);
    this.setObjective('Clear the blast radius', 3, [this.marker(0, 33, 'SAFE', 'objective', 4)], 'GET BEYOND 25 M OF THE TOWER', { x: 0, z: 33 });
    this.setTimer('DETONATION', this.fuse, true);
  }

  detonate() {
    const g = this.game;
    const p = this.player;
    const L = this.world.layout;
    this.phase = 4;
    this.clearTimer();
    const tower = L.tower;
    const top = new THREE.Vector3(tower[0], (this.world.relay ? this.world.relay.topY : this.world.y0 + 16) - 2, tower[1]);
    this.world.detonateRelay();
    g.fx.explosion(top, 2.2);
    g.fx.explosion(new THREE.Vector3(tower[0], this.world.y0 + 1.4, tower[1]), 1.1);
    const d = Math.hypot(p.pos.x - tower[0], p.pos.z - tower[1]);
    g.audio.explosion(d);
    g.addShake(Math.max(0.15, Math.min(1.3, 1.35 - d / 70)));
    if (d < 27 && p.alive) {
      const dmg = Math.round(68 * Math.max(0.18, Math.min(1, 1 - d / 40)));
      p.takeDamage(dmg, top, 'explosion');
    }
    if (!p.alive) return;
    g.ui.banner('RIDGE DESTROYED');
    for (const [x, z] of [[24, 32], [17, 38], [-8, -29], [4, -30]]) {
      const e = this.spawn({ x, z, facing: 0 });
      e.alert(p.pos, false);
      e.lastKnown.copy(p.pos);
      e.reveal = 5;
    }
    const ex = L.exfil;
    this.world.makeBeacon(ex[0], ex[1], 0x6fe08f);
    this.setObjective('Exfil to the extraction point', 4, [this.marker(ex[0], ex[1], 'LZ', 'lz', 4.0)], 'GREEN SMOKE MARKED', { x: ex[0], z: ex[1] });
    this.say('OVERWATCH', 'Good effect on target. Ridge is blind. QRF inbound from the south — get to the western LZ. Smoke is up.', 6.0);
  }
}

class MissionThree extends BaseMission {
  start() {
    const g = this.game;
    const L = this.world.layout;
    const defs = [
      { x: 3.2, z: 21.4, facing: 0, stationary: true },
      { x: -3.4, z: 21.0, facing: 0.1, stationary: true },
      { x: 8.5, z: 9.0, facing: 0, patrol: [[8.5, 9], [0, 6.8], [-8.5, 7.5], [-4, 1.5], [9, 2.5]] },
      { x: -12.5, z: -6.3, facing: 0, stationary: true },
      { x: -7.0, z: -6.4, facing: 0.2, stationary: true },
      { x: -7.6, z: -12.3, facing: 2.3, stationary: true },
      { x: 12, z: 0.6, facing: 0, stationary: true },
      { x: 17.4, z: 1.0, facing: -0.3, stationary: true },
      { x: 13.0, z: -7.2, facing: 0, stationary: true },
      { x: 18.6, z: 18.8, facing: 0.3, stationary: true },
      { x: 23.8, z: 18.0, facing: -0.3, stationary: true },
      { x: -15.5, z: 12.6, facing: 1.4, stationary: true },
      { x: -20.0, z: 3.8, facing: 1.5, stationary: true },
      { x: -24.0, z: 20.0, facing: 2.4, stationary: true },
      { x: 10.5, z: 14.5, facing: 0.5, patrol: [[10.5, 14.5], [12, 10], [22, 4], [11, 6.5]] },
    ];
    for (const d of defs) this.spawn(d);
    this.commander = this.spawn({ x: L.commander[0], z: L.commander[1], facing: 0, stationary: true, elite: true, name: 'COLONEL VOLKOV' });
    this.holdT = 0;
    this.wave2 = false;
    this.phase = 0;
    this.setObjective('Infiltrate the Foundry', 0, [this.marker(0, 32, 'OBJ', 'objective', 4.2)], 'MAIN GATE // SOUTH WALL', { x: 0, z: 32 });
    this.radioAfter(3.2, 'OVERWATCH', 'Foundry is where Black Meridian moves everything: weapons, fuel, orders. Volkov runs the cell from the command bunker.', 5.6);
    this.radioAfter(10.5, 'OVERWATCH', 'Cut the head off and the valley folds. Watch the towers — they flood the yard at night.', 5.2);
    this.radioAfter(18.0, 'MAKO', 'I count a lot of muzzle flashes on that wall. Let us make them come to us.', 4.4);
  }

  spawnWave(positions) {
    const p = this.player;
    for (const [x, z] of positions) {
      const e = this.spawn({ x, z, facing: Math.atan2(0 - x, 66 - z) });
      e.alert(p.pos, false);
      e.lastKnown.copy(p.pos);
      e.reveal = 5;
    }
  }

  tick(dt) {
    const g = this.game;
    const p = this.player;
    const L = this.world.layout;
    const Y = this.world.y0;
    if (this.phase === 0) {
      if (Math.hypot(p.pos.x - 0, p.pos.z - 32) < 17) {
        this.phase = 1;
        g.ui.banner('THE FOUNDRY');
        this.say('OVERWATCH', 'You are inside the wire. Volkov is in the command bunker on the north side. He will not come quietly.', 5.4);
        this.setObjective('Eliminate Colonel Volkov', 1, [this.markerAt(L.commander[0], Y + 5.4, L.commander[1], 'V', 'target')], 'COMMAND BUNKER // NORTH SIDE', { x: L.commander[0], z: L.commander[1] });
        this.commander.alert(p.pos, true);
      }
    } else if (this.phase === 1) {
      if (!this.commander.alive) this.beginHold();
    } else if (this.phase === 2) {
      this.holdT -= dt;
      this.setTimer('QRF INBOUND', this.holdT, this.holdT <= 10);
      this.setExtra(`HOSTILES IN SECTOR: ${this.aliveCount()}`);
      if (!this.wave2 && this.holdT <= 20) {
        this.wave2 = true;
        this.spawnWave([[-32, 88], [30, 90], [2, 98], [-12, 101]]);
        g.ui.banner('SECOND WAVE');
        this.say('OVERWATCH', 'Second wave coming out of the treeline, south of the LZ! Hold what you have!', 5);
      }
      if (this.holdT <= 0) {
        this.clearTimer();
        if (Math.hypot(p.pos.x, p.pos.z - 66) < 19) this.extract();
        else {
          this.phase = 3;
          this.setObjective('Reach the LZ for extraction', 3, [this.marker(0, 66, 'LZ', 'lz', 4.0)], 'BIRD ON STATION', { x: 0, z: 66 });
          this.say('OVERWATCH', 'Bird is on station and burning fuel! Get to the helipad, now!', 4.6);
        }
      }
    } else if (this.phase === 3) {
      if (Math.hypot(p.pos.x, p.pos.z - 66) < 15) this.extract();
    }
  }

  beginHold() {
    const g = this.game;
    this.phase = 2;
    this.holdT = 40;
    this.wave2 = false;
    g.ui.banner('QRF INBOUND');
    this.say('OVERWATCH', 'Volkov is down! QRF is inbound on the LZ. Get to the helipad south of the wall and hold it until the bird lands.', 6.0);
    this.world.makeBeacon(0, 66, 0x6fe08f);
    this.setObjective('Hold the landing zone', 2, [this.marker(0, 66, 'LZ', 'lz', 4.0)], 'HOLD THE HELIPAD', { x: 0, z: 66 });
    this.setTimer('QRF INBOUND', this.holdT, false);
    this.spawnWave([[-26, 80], [26, 82], [-7, 94], [8, 96]]);
    this.radioAfter(9.5, 'MAKO', 'They are pouring out of the treeline! Keep your head down, I have the left flank!', 4.4);
  }

  extract() {
    this.done = true;
    this.clearTimer();
    this.clearInteracts();
    this.game.completeMission();
  }
}

export function createMissionRunner(game, def) {
  if (def.id === 'relay-ridge') return new MissionTwo(game, def);
  if (def.id === 'last-light') return new MissionThree(game, def);
  return new MissionOne(game, def);
}
