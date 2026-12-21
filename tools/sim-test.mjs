// Headless logic check: road generation + vehicle physics on the road (no rendering).
import { buildRoad, ROAD_HALF, ROAD_LENGTH } from '../src/road.js';
import { Vehicle } from '../src/car.js';
import { CARS } from '../src/cars.js';

const road = buildRoad();
console.log('road samples', road.N, 'length', road.L);

// road sanity: curvature, slope, no overlap of samples far apart in s
let maxK = 0, maxSlope = 0, minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
for (let i = 0; i < road.N; i++) {
  const p = road.samples[i];
  maxK = Math.max(maxK, Math.abs(p.k));
  if (i > 0) {
    const q = road.samples[i - 1];
    maxSlope = Math.max(maxSlope, Math.abs(p.y - q.y) / road.step);
  }
  minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
  minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
}
console.log('max |curvature|', maxK.toFixed(4), '=> min radius', (1 / maxK).toFixed(1), 'm');
console.log('max slope', (maxSlope * 100).toFixed(1), '%');
console.log('bounds x', minX.toFixed(0), maxX.toFixed(0), 'z', minZ.toFixed(0), maxZ.toFixed(0));

// self-proximity check (samples at least 200 m apart should be far in space)
let minSep = 1e9;
for (let i = 0; i < road.N; i += 5) {
  for (let j = i + 100; j < road.N; j += 15) {
    const a = road.samples[i], b = road.samples[j];
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d < minSep) minSep = d;
  }
}
console.log('min separation of road parts >=200m apart:', minSep.toFixed(1), 'm');

// ---------- drive each car flat out along the road with a simple autopilot ----------
const H = 1 / 120;
for (let ci = 0; ci < CARS.length; ci++) {
  const spec = CARS[ci];
  const car = new Vehicle(spec);
  const start = road.place(40, -1.5);
  car.reset(start.x, start.z, start.hd, start.y);
  let hint = 20;
  let t = 0, t100 = null, vmax = 0, proj = null, offs = 0;
  let crashed = 0;
  const T = 90;
  while (t < T) {
    // autopilot: aim for a point ahead on the road
    proj = road.project(car.x, car.z, hint);
    hint = proj.i;
    const look = road.place(proj.s + 9 + car.speed * 0.45, -0.6);
    const dx = look.x - car.x, dz = look.z - car.z;
    // desired heading -> convert to steering command
    const want = Math.atan2(dx, dz);
    let dh = want - car.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    let steer = Math.max(-1, Math.min(1, dh * 2.2));
    // slow for bends
    let kAhead = 0.0005;
    for (let j = 0; j < 7; j++) {
      const dd = 5 + car.speed * 0.3 * j + car.speed * car.speed * 0.004 * j;
      kAhead = Math.max(kAhead, Math.abs(road.pointAt(proj.s + dd).k));
    }
    const vT = Math.min(Math.sqrt((spec.grip * 8.2) / kAhead), 90);
    const thr = car.vx < vT ? 1 : 0;
    const brk = car.vx > vT + 1.5 ? 1 : 0;
    if (Math.abs(proj.lat) > ROAD_HALF - 0.2) crashed++;
    const yA = road.pointAt(proj.s + 3).y, yB = road.pointAt(proj.s - 3).y;
    const pitch = Math.atan2(yA - yB, 6);
    car.update(H, { throttle: thr, brake: brk, steer, handbrake: 0 }, { pitch, gripMul: 1 });
    // integrate + clamp like main.js
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const lx = Math.cos(car.heading), lz = -Math.sin(car.heading);
    car.x += (fx * car.vx + lx * car.vy) * H;
    car.z += (fz * car.vx + lz * car.vy) * H;
    let p2 = road.project(car.x, car.z, hint);
    hint = p2.i;
    const limit = ROAD_HALF - 0.32;
    const sC = Math.max(2, Math.min(ROAD_LENGTH - 2, p2.s));
    const latC = Math.max(-limit, Math.min(limit, p2.lat));
    if (sC !== p2.s || latC !== p2.lat) {
      const pc = road.place(sC, latC);
      let nx = pc.x - car.x, nz = pc.z - car.z;
      const nl = Math.hypot(nx, nz);
      if (nl > 1e-5) {
        nx /= nl; nz /= nl;
        const wv = car.worldVelocity();
        const vn = wv.x * nx + wv.z * nz;
        if (vn < 0) {
          const hit = -vn;
          car.setWorldVelocity(wv.x - nx * vn * (hit > 1.5 ? 1.22 : 1.0), wv.z - nz * vn * (hit > 1.5 ? 1.22 : 1.0));
          if (hit > 2.2) {
            const w2 = car.worldVelocity();
            car.setWorldVelocity(w2.x * 0.86, w2.z * 0.86);
            car.damage = Math.min(100, car.damage + hit * 1.1);
          }
          car.r *= 0.8;
        }
      }
      car.x = pc.x; car.z = pc.z;
      p2 = { ...p2, s: sC, lat: latC, y: pc.y };
      hint = Math.round(sC / 2);
    }
    car.y = p2.y;
    t += H;
    if (t100 == null && car.vx * 3.6 >= 100) t100 = t;
    vmax = Math.max(vmax, car.vx * 3.6);
    offs = Math.max(offs, Math.abs(p2.lat));
    if (p2.s > ROAD_LENGTH - 60) break;
  }
  console.log(
    `${spec.name}: 0-100 in ${t100 ? t100.toFixed(2) + 's' : 'n/a'}, top ${vmax.toFixed(0)} km/h, ` +
    `reached s=${proj.s.toFixed(0)}m in ${t.toFixed(1)}s, max |lat| ${offs.toFixed(2)}m, rail hits ${crashed}, damage ${car.damage.toFixed(0)}`
  );
}

// ---------- standstill, braking and reverse checks ----------
{
  const spec = CARS[0];
  const car = new Vehicle(spec);
  const st = road.place(300, 0);
  car.reset(st.x, st.z, st.hd, st.y);
  // 0-100 straight (flat)
  let t = 0, t100 = null;
  while (t < 12) {
    car.update(H, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, { pitch: 0 });
    t += H;
    if (t100 == null && car.vx * 3.6 >= 100) t100 = t;
    if (t100 != null) break;
  }
  console.log('straight 0-100:', t100 ? t100.toFixed(2) + 's at ' + (car.vx * 3.6).toFixed(0) + ' km/h gear ' + car.gearLabel : 'FAILED');
  // brake to stop
  let bt = 0;
  while (car.vx > 0.2 && bt < 10) {
    car.update(H, { throttle: 0, brake: 1, steer: 0, handbrake: 0 }, { pitch: 0 });
    bt += H;
  }
  console.log('100-0 braking:', bt.toFixed(2) + 's,', (car.vx * 3.6).toFixed(1), 'km/h left');
  // reverse
  let rt = 0;
  while (rt < 2.5) {
    car.update(H, { throttle: 0, brake: 1, steer: 0, handbrake: 0 }, { pitch: 0 });
    rt += H;
  }
  console.log('after holding brake 2.5s:', 'vx', car.vx.toFixed(2), 'reverse', car.reverse, 'gear', car.gearLabel);
  // handbrake turn: check yaw develops
  const c2 = new Vehicle(CARS[0]);
  c2.reset(st.x, st.z, st.hd, st.y);
  c2.vx = 25;
  for (let i = 0; i < 120; i++) c2.update(H, { throttle: 0, brake: 0, steer: 1, handbrake: 1 }, { pitch: 0 });
  console.log('handbrake turn 1s: yaw rate', c2.r.toFixed(2), 'rad/s, lateral speed', c2.vy.toFixed(2), 'slide', c2.slide.toFixed(2));
  // full-lock at speed without handbrake: should corner, not spin out instantly
  const c3 = new Vehicle(CARS[0]);
  c3.reset(st.x, st.z, st.hd, st.y);
  c3.vx = 30;
  let maxR = 0;
  for (let i = 0; i < 240; i++) {
    c3.update(H, { throttle: 0.4, brake: 0, steer: 1, handbrake: 0 }, { pitch: 0 });
    maxR = Math.max(maxR, Math.abs(c3.r));
  }
  console.log('full lock at 30 m/s: max yaw', maxR.toFixed(2), 'rad/s, speed after 2s', (c3.vx).toFixed(1), 'vy', c3.vy.toFixed(2));
  // low speed full lock radius
  const c4 = new Vehicle(CARS[0]);
  c4.reset(st.x, st.z, st.hd, st.y);
  c4.vx = 5;
  for (let i = 0; i < 360; i++) c4.update(H, { throttle: 0.2, brake: 0, steer: 1, handbrake: 0 }, { pitch: 0 });
  console.log('low speed full lock: yaw rate', c4.r.toFixed(2), 'vx', c4.vx.toFixed(1));
}
