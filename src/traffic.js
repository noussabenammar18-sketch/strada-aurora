// AI road users: race opponents (with a simple racing line and corner speed model) and traffic.
import * as THREE from 'three';
import { buildCarMesh, CARS, PAINTS } from './cars.js';
import { ROAD_LENGTH } from './road.js';

const clamp = THREE.MathUtils.clamp;

function vmaxOf(spec) {
  const wheelRpm = spec.redline / (spec.final * spec.gears[spec.gears.length - 1]);
  return ((wheelRpm / 60) * 2 * Math.PI * spec.wheelR) * 0.86;
}

export class Opponents {
  constructor(scene, road) {
    this.scene = scene;
    this.road = road;
    this.cars = [];
    this._seed = 4242;
  }

  rnd() {
    this._seed = (this._seed * 16807) % 2147483647;
    return (this._seed - 1) / 2147483646;
  }

  clear() {
    for (const c of this.cars) {
      this.scene.remove(c.mesh.group);
      c.mesh.group.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry) o.geometry.dispose();
        }
      });
    }
    this.cars = [];
  }

  spawn(racer, s, lat, v, specIdx, paintIdx, skill = 1) {
    const spec = CARS[specIdx];
    const mesh = buildCarMesh(spec, PAINTS[paintIdx].hex);
    mesh.group.rotation.order = 'YXZ';
    this.scene.add(mesh.group);
    const c = {
      mesh, spec, s, lat, latTarget: lat, v, racer, skill,
      lane: lat, done: false, x: 0, y: 0, z: 0, hd: 0, vmax: vmaxOf(spec),
    };
    this.cars.push(c);
    return c;
  }

  setupRace(s0) {
    this.clear();
    const specs = [1, 0, 2, 1, 0];
    const paints = [2, 0, 3, 4, 5];
    // the player starts at the back of the grid (6th); rivals line up ahead in pairs
    for (let i = 0; i < 5; i++) {
      const s = s0 + 8 + Math.floor(i / 2) * 9 + (i % 2) * 2;
      const lat = i % 2 === 0 ? 1.9 : -1.9;
      this.spawn(true, s, lat, 0, specs[i], paints[i], 0.88 + i * 0.02);
    }
  }

  setupTraffic(sPlayer, initial) {
    this.clear();
    const n = initial ? 5 : 2;
    for (let i = 0; i < n; i++) this.spawnTraffic(sPlayer, i);
    this.spawnTraffic(sPlayer, 0, true);
    this.spawnTraffic(sPlayer, 0, true, true);
  }

  spawnTraffic(playerS, offset = 0, oncoming = false, behind = false) {
    const L = ROAD_LENGTH;
    let s;
    let lat;
    let v;
    if (oncoming) {
      s = playerS + 130 + this.rnd() * 260 + offset * 60;
      lat = 2.55;
      v = -(15 + this.rnd() * 8);
      if (s > L - 8) return null;
    } else if (behind) {
      s = playerS - 45 - this.rnd() * 50;
      lat = -2.55;
      v = 16 + this.rnd() * 6;
      if (s < 8) return null;
    } else {
      s = playerS + 55 + this.rnd() * 220 + offset * 45;
      lat = -2.55;
      v = 15 + this.rnd() * 8;
      if (s > L - 8) return null;
    }
    const specIdx = Math.floor(this.rnd() * CARS.length);
    const paintIdx = Math.floor(this.rnd() * PAINTS.length);
    return this.spawn(false, s, lat, v, specIdx, paintIdx, 1);
  }

  remove(c) {
    this.scene.remove(c.mesh.group);
    c.mesh.group.traverse((o) => {
      if (o.isMesh && o.geometry) o.geometry.dispose();
    });
    const i = this.cars.indexOf(c);
    if (i >= 0) this.cars.splice(i, 1);
  }

  update(dt, playerS, raceTime, freeDrive, finishS) {
    const road = this.road;
    const L = ROAD_LENGTH;
    const removeList = [];

    // ---------- traffic bookkeeping ----------
    if (freeDrive) {
      let ahead = 0, onc = 0, beh = 0;
      for (const c of this.cars) {
        const rel = c.s - playerS;
        if (rel < -130 || rel > 430 || c.s < 5 || c.s > L - 5) {
          removeList.push(c);
          continue;
        }
        if (c.v > 0) { if (rel > 0) ahead++; else if (rel > -110) beh++; } else if (rel > 0) onc++;
      }
      for (const c of removeList) this.remove(c);
      let guard = 0;
      while (ahead < 4 && guard++ < 8) {
        if (this.spawnTraffic(playerS, 0)) ahead++; else break;
      }
      guard = 0;
      while (onc < 3 && guard++ < 8) {
        if (this.spawnTraffic(playerS, 0, true)) onc++; else break;
      }
      if (beh < 1) this.spawnTraffic(playerS, 0, false, true);
    } else {
      for (const c of this.cars) {
        if (c.s > L - 4) c.s = L - 4;
      }
    }

    // ---------- movement ----------
    for (const c of this.cars) {
      if (c.racer) {
        // worst corner inside the braking zone ahead
        let kMax = 0.0005;
        for (let j = 0; j < 6; j++) {
          const d = 6 + c.v * 0.3 * j + c.v * c.v * 0.0045 * j;
          kMax = Math.max(kMax, Math.abs(road.pointAt(c.s + d).k));
        }
        const pA = road.pointAt(c.s + 12 + c.v * 0.75);
        let vT = Math.sqrt((c.spec.grip * 8.6) / kMax) * c.skill;
        vT = Math.min(vT, c.vmax);
        if (c.done) vT = 0;
        const accel = 4.0 + 2.0 * (1 - Math.min(1, c.v / c.vmax));
        c.v += clamp(vT - c.v, -9.5 * dt, accel * dt);
        c.latTarget = clamp(pA.k * 400, -2.15, 2.15);
        c.lat += clamp(c.latTarget - c.lat, -3.0 * dt, 3.0 * dt);
        c.s += c.v * dt;
        if (!c.done && c.s >= finishS) c.done = true;
      } else {
        c.s += c.v * dt;
      }

      const p = road.pointAt(c.s);
      const lx = Math.cos(p.hd);
      const lz = -Math.sin(p.hd);
      c.x = p.x + lx * c.lat;
      c.z = p.z + lz * c.lat;
      c.y = p.y;
      c.hd = p.hd;
      c.k = p.k;

      const g = c.mesh.group;
      g.position.set(c.x, c.y, c.z);
      if (c.v >= 0) {
        g.rotation.y = p.hd;
        c.mesh.body.rotation.z = clamp(p.k * c.v * c.v * 0.002, -0.05, 0.05);
      } else {
        g.rotation.y = p.hd + Math.PI;
        c.mesh.body.rotation.z = 0;
      }
      const spin = (c.s / c.spec.wheelR) * (c.v >= 0 ? 1 : -1);
      for (const w of c.mesh.wheels) {
        w.spin.rotation.x = spin;
        if (w.front && c.racer) w.pivot.rotation.y = clamp(p.k * 45, -0.35, 0.35);
      }
    }
  }
}
