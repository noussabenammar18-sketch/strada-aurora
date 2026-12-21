// STRADA · Passo Aurora — main game loop, menus, state, camera and HUD glue.
import * as THREE from 'three';
import { buildRoad, ROAD_HALF, SECTIONS, ROAD_LENGTH } from './road.js';
import { createWorld } from './world.js';
import { CARS, PAINTS, buildCarMesh, topSpeedKmh } from './cars.js';
import { Vehicle } from './car.js';
import { Opponents } from './traffic.js';
import { Hud, fmtTime } from './hud.js';
import { EngineAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------ renderer
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 9000);

// ------------------------------------------------------------------ world & actors
const road = buildRoad();
const world = createWorld(road, scene);
const hud = new Hud(road);
const audio = new EngineAudio();
const opponents = new Opponents(scene, road);

const cfg = { mode: 'free', car: 0, paint: 0, weather: 'clear', section: 0 };

const MODES = [
  { id: 'free', name: 'قيادة حرة', sub: 'مرور · مثبت سرعة' },
  { id: 'trial', name: 'سباق زمني', sub: 'ضد الساعة' },
  { id: 'race', name: 'سباق الطريق', sub: '5 منافسين' },
];
const MODE_NAMES = { free: 'قيادة حرة', trial: 'سباق زمني', race: 'سباق الطريق' };
const WEATHERS = [
  { id: 'clear', name: 'صافٍ' },
  { id: 'sunset', name: 'غروب' },
  { id: 'rain', name: 'مطر' },
  { id: 'fog', name: 'ضباب' },
];
const NIGHT_WEATHERS = ['sunset', 'rain', 'fog'];

let vehicle = new Vehicle(CARS[cfg.car]);
let carMesh = buildCarMesh(CARS[cfg.car], PAINTS[cfg.paint].hex);
scene.add(carMesh.group);

// game state
let state = 'menu'; // menu | playing | paused | finished
let runTime = 0;
let raceTime = 0;
let hint = 0;
let sStart = 0;
let sFinish = ROAD_LENGTH - 30;
let splits = [];
let splitsDone = 0;
let cruise = false;
let shake = 0;
let camMode = 0;
let needRestart = false;
let proj = null;
let pitch = 0;
let best = null;
try {
  const raw = JSON.parse(localStorage.getItem('strada-aurora-best') || 'null');
  if (typeof raw === 'number') best = raw;
} catch (e) {
  best = null;
}

// ------------------------------------------------------------------ input
const keys = { left: false, right: false, up: false, down: false, hand: false };
const keyMap = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  Space: 'hand',
};

window.addEventListener('keydown', (e) => {
  if (keyMap[e.code]) {
    keys[keyMap[e.code]] = true;
    e.preventDefault();
  }
  if (e.repeat) return;
  if (e.code === 'Escape') togglePause();
  else if (e.code === 'KeyR' && state === 'playing') recover();
  else if (e.code === 'KeyC' && state !== 'menu') camMode = (camMode + 1) % 3;
  else if (e.code === 'KeyV' && state === 'playing' && cfg.mode === 'free') {
    cruise = !cruise;
    hud.toast(cruise ? 'مثبت السرعة: يعمل' : 'مثبت السرعة: متوقف');
  } else if (e.code === 'Enter' && (state === 'menu' || state === 'finished')) {
    startRun();
  }
});
window.addEventListener('keyup', (e) => {
  if (keyMap[e.code]) {
    keys[keyMap[e.code]] = false;
    e.preventDefault();
  }
});
window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
});

// touch controls
for (const btn of document.querySelectorAll('#touch button')) {
  const k = btn.dataset.k;
  const on = (e) => {
    e.preventDefault();
    keys[k] = true;
    btn.classList.add('on');
  };
  const off = (e) => {
    e.preventDefault();
    keys[k] = false;
    btn.classList.remove('on');
  };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointerleave', off);
  btn.addEventListener('pointercancel', off);
}
const isTouch = () => window.matchMedia('(pointer: coarse)').matches;

// ------------------------------------------------------------------ camera helpers
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const focus = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const tmpL = new THREE.Vector3();
let camInit = false;
let orbitT = 0.6;

// ------------------------------------------------------------------ menu UI
const ui = { mode: [], car: [], paint: [], weather: [], section: [] };

function buildMenu() {
  // modes
  const ml = $('mode-list');
  for (const m of MODES) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.innerHTML = `${m.name}<small>${m.sub}</small>`;
    b.onclick = () => { cfg.mode = m.id; markDirty(); refreshMenu(); };
    ml.appendChild(b);
    ui.mode.push({ el: b, id: m.id });
  }
  // cars
  const cl = $('car-list');
  CARS.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'car-card';
    b.innerHTML = `<b>${c.name}</b><span>${c.desc}</span><i>${c.hp} hp</i>`;
    b.onclick = () => {
      if (cfg.car === i) return;
      cfg.car = i;
      rebuildCar();
      markDirty();
      refreshMenu();
    };
    cl.appendChild(b);
    ui.car.push({ el: b, id: i });
  });
  // paints
  const pl = $('paint-list');
  PAINTS.forEach((p, i) => {
    const b = document.createElement('button');
    b.className = 'paint';
    b.title = p.name;
    b.style.background = `#${p.hex.toString(16).padStart(6, '0')}`;
    b.onclick = () => {
      cfg.paint = i;
      carMesh.setPaint(PAINTS[i].hex);
      markDirty();
      refreshMenu();
    };
    pl.appendChild(b);
    ui.paint.push({ el: b, id: i });
  });
  // weather
  const wl = $('weather-list');
  for (const w of WEATHERS) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = w.name;
    b.onclick = () => {
      cfg.weather = w.id;
      applyWeather(cfg.weather);
      markDirty();
      refreshMenu();
    };
    wl.appendChild(b);
    ui.weather.push({ el: b, id: w.id });
  }
  // sections
  const sl = $('section-list');
  SECTIONS.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.innerHTML = `${s.ar}<small>${s.it}</small>`;
    b.onclick = () => {
      cfg.section = i;
      if (state === 'menu') orbitPlace();
      markDirty();
      refreshMenu();
    };
    sl.appendChild(b);
    ui.section.push({ el: b, id: i });
  });
}

function refreshMenu() {
  for (const x of ui.mode) x.el.classList.toggle('sel', x.id === cfg.mode);
  for (const x of ui.car) x.el.classList.toggle('sel', x.id === cfg.car);
  for (const x of ui.paint) x.el.classList.toggle('sel', x.id === cfg.paint);
  for (const x of ui.weather) x.el.classList.toggle('sel', x.id === cfg.weather);
  for (const x of ui.section) x.el.classList.toggle('sel', x.id === cfg.section);

  const c = CARS[cfg.car];
  $('car-stats').innerHTML =
    `<div class="stat"><b>${c.hp}</b><span>HP</span></div>` +
    `<div class="stat"><b>${c.mass}</b><span>KG</span></div>` +
    `<div class="stat"><b>${Math.round(topSpeedKmh(c))}</b><span>KM/H</span></div>` +
    `<div class="stat"><b>${c.grip.toFixed(2)}</b><span>GRIP G</span></div>`;

  const btn = $('start-btn');
  if (state === 'menu') btn.textContent = 'ابدأ القيادة';
  else if (state === 'paused') btn.textContent = needRestart ? 'ابدأ من جديد' : 'متابعة';
  else if (state === 'finished') btn.textContent = 'إعادة المحاولة';
}

function markDirty() {
  if (state === 'paused') needRestart = true;
  if (state === 'finished') {
    $('result').classList.add('hidden');
  }
}

function applyWeather(name) {
  const w = world.setWeather(name);
  renderer.toneMappingExposure = w.exposure;
  const night = NIGHT_WEATHERS.includes(name);
  if (carMesh) carMesh.setLights(night);
}

function rebuildCar() {
  scene.remove(carMesh.group);
  carMesh.group.traverse((o) => {
    if (o.isMesh && o.geometry) o.geometry.dispose();
  });
  carMesh = buildCarMesh(CARS[cfg.car], PAINTS[cfg.paint].hex);
  scene.add(carMesh.group);
  carMesh.setLights(NIGHT_WEATHERS.includes(cfg.weather));
  vehicle = new Vehicle(CARS[cfg.car]);
  if (state === 'menu') orbitPlace();
  carMesh.group.position.set(vehicle.x, vehicle.y, vehicle.z);
  carMesh.group.rotation.y = vehicle.heading;
}

// ------------------------------------------------------------------ run control
function placePlayer(s, lat) {
  const p = road.place(s, lat);
  vehicle.reset(p.x, p.z, p.hd, p.y);
  hint = Math.round(clamp(s, 0, ROAD_LENGTH) / 2);
  proj = { s, lat, y: p.y, hd: p.hd, k: p.k, dx: p.dx, dz: p.dz, i: hint };
}

function orbitPlace() {
  const s = Math.min(Math.round((SECTIONS[cfg.section].t * ROAD_LENGTH) / 2) * 2 + 10, ROAD_LENGTH - 500);
  placePlayer(s, -2.2);
  carMesh.group.position.set(vehicle.x, vehicle.y, vehicle.z);
  carMesh.group.rotation.y = vehicle.heading;
}

function startRun() {
  audio.start();
  opponents.clear();
  vehicle = new Vehicle(CARS[cfg.car]);
  const base = Math.round((SECTIONS[cfg.section].t * ROAD_LENGTH) / 2) * 2;
  if (cfg.mode === 'race') sStart = Math.min(base + 70, ROAD_LENGTH - 900);
  else sStart = Math.min(base + 10, ROAD_LENGTH - 500);
  sFinish = ROAD_LENGTH - 30;
  runTime = 0;
  raceTime = 0;
  splits = [];
  splitsDone = 0;
  cruise = false;
  shake = 0;
  needRestart = false;
  placePlayer(sStart, cfg.mode === 'race' ? -1.7 : -2.2);
  applyWeather(cfg.weather);
  if (cfg.mode === 'race') opponents.setupRace(sStart);
  else opponents.setupTraffic(sStart, true);

  camInit = false;
  state = 'playing';
  acc = 0;
  $('overlay').classList.remove('show');
  $('result').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('damage').classList.add('hidden');
  if (isTouch()) $('touch').classList.remove('hidden');
  hud.setMode(MODE_NAMES[cfg.mode]);
  hud.cache = {};
  refreshMenu();
}

function resume() {
  state = 'playing';
  needRestart = false;
  lastT = performance.now();
  $('overlay').classList.remove('show');
  if (isTouch()) $('touch').classList.remove('hidden');
}

function togglePause() {
  if (state === 'playing') {
    state = 'paused';
    needRestart = false;
    $('overlay').classList.add('show');
    $('touch').classList.add('hidden');
    refreshMenu();
  } else if (state === 'paused') {
    if (needRestart) startRun();
    else resume();
  }
}

function recover() {
  const s = clamp(proj.s, 6, ROAD_LENGTH - 6);
  placePlayer(s, -2.2);
  vehicle.damage = 0;
  shake = 0;
  camInit = false;
  if (cfg.mode !== 'free') {
    runTime += 3;
    hud.toast('تمت الاستعادة · +3 ثوانٍ');
  } else {
    hud.toast('تمت الاستعادة');
  }
}

function finishRun() {
  if (state !== 'playing') return;
  state = 'finished';
  cruise = false;
  let html = '';
  if (cfg.mode === 'trial') {
    const isNew = best == null || runTime < best;
    const prevBest = best;
    if (isNew) {
      best = runTime;
      try { localStorage.setItem('strada-aurora-best', JSON.stringify(best)); } catch (e) { /* ignore */ }
    }
    html =
      `<h2>${isNew ? 'رقم قياسي جديد!' : 'انتهى السباق الزمني'}</h2>` +
      `<div class="big">${fmtTime(runTime)}</div>` +
      `<p>${isNew ? 'أفضل وقت لك على هذا الطريق.' : `أفضل وقت: ${fmtTime(prevBest)} · الفارق: +${(runTime - prevBest).toFixed(2)} ث`}</p>`;
  } else {
    const pos = 1 + opponents.cars.filter((c) => c.racer && (c.done || c.s > proj.s)).length;
    const medal = ['', '🥇 المركز الأول', '🥈 المركز الثاني', '🥉 المركز الثالث'][pos];
    html =
      `<h2>${medal || `المركز ${pos}`}</h2>` +
      `<div class="big">${fmtTime(runTime)}</div>` +
      `<p>${pos === 1 ? 'فزت على الطريق الجبلي!' : `أنهيت السباق في المركز ${pos} من 6.`}</p>`;
  }
  $('result').innerHTML = html;
  $('result').classList.remove('hidden');
  $('overlay').classList.add('show');
  $('touch').classList.add('hidden');
  refreshMenu();
}

// ------------------------------------------------------------------ simulation
const H = 1 / 120;
let acc = 0;

function physicsStep(h) {
  let steer = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  let thr = keys.up ? 1 : 0;
  let brk = keys.down ? 1 : 0;
  const hb = keys.hand ? 1 : 0;
  if (state === 'finished') {
    thr = 0;
    brk = 1;
    steer = 0;
  }
  if (cruise && state === 'playing' && cfg.mode === 'free' && thr === 0 && brk === 0) {
    const err = 30 - vehicle.vx;
    if (err > 0) thr = clamp(err * 0.14, 0, 0.5);
    else brk = clamp(-err * 0.1, 0, 0.35);
  }

  const ys = clamp(proj.s, 3, ROAD_LENGTH - 3);
  const yA = road.pointAt(ys + 3).y;
  const yB = road.pointAt(ys - 3).y;
  pitch = Math.atan2(yA - yB, 6);

  vehicle.update(h, { throttle: thr, brake: brk, steer, handbrake: hb }, { pitch, gripMul: 1 });

  const fx = Math.sin(vehicle.heading);
  const fz = Math.cos(vehicle.heading);
  const lx = Math.cos(vehicle.heading);
  const lz = -Math.sin(vehicle.heading);
  vehicle.x += (fx * vehicle.vx + lx * vehicle.vy) * h;
  vehicle.z += (fz * vehicle.vx + lz * vehicle.vy) * h;

  proj = road.project(vehicle.x, vehicle.z, hint);
  hint = proj.i;

  // corridor containment: road ends and guard rails
  const limit = ROAD_HALF - 0.32;
  const sC = clamp(proj.s, 2, ROAD_LENGTH - 2);
  const latC = clamp(proj.lat, -limit, limit);
  if (sC !== proj.s || latC !== proj.lat) {
    const p = road.place(sC, latC);
    let nx = p.x - vehicle.x;
    let nz = p.z - vehicle.z;
    const nl = Math.hypot(nx, nz);
    if (nl > 1e-5) {
      nx /= nl;
      nz /= nl;
      const wv = vehicle.worldVelocity();
      const vn = wv.x * nx + wv.z * nz; // negative = moving into the barrier
      if (vn < 0) {
        const hit = -vn;
        const bounce = hit > 1.5 ? 1.22 : 1.0;
        vehicle.setWorldVelocity(wv.x - nx * vn * bounce, wv.z - nz * vn * bounce);
        if (hit > 2.2) {
          const w2 = vehicle.worldVelocity();
          vehicle.setWorldVelocity(w2.x * 0.86, w2.z * 0.86);
          vehicle.damage = Math.min(100, vehicle.damage + hit * 1.1);
          shake = Math.max(shake, Math.min(1, hit * 0.09));
        }
        vehicle.r *= 0.8;
      }
    }
    vehicle.x = p.x;
    vehicle.z = p.z;
    proj = { i: Math.round(sC / 2), s: sC, lat: latC, y: p.y, hd: p.hd, k: p.k, dx: p.dx, dz: p.dz };
    hint = proj.i;
  }
  vehicle.y = proj.y;
}

function handleCrashes() {
  for (const c of opponents.cars) {
    const dx = vehicle.x - c.x;
    const dz = vehicle.z - c.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 3.1 * 3.1) continue;
    const d = Math.sqrt(d2) || 0.001;
    const nx = dx / d;
    const nz = dz / d;
    const overlap = 3.0 - d;
    if (overlap > 0) {
      vehicle.x += nx * overlap;
      vehicle.z += nz * overlap;
    }
    const wv = vehicle.worldVelocity();
    const avx = c.dxDir * c.v;
    const avz = c.dzDir * c.v;
    const rvn = (wv.x - avx) * nx + (wv.z - avz) * nz;
    if (rvn < 0) {
      const j = rvn * 1.15;
      vehicle.setWorldVelocity(wv.x - nx * j, wv.z - nz * j);
      if (rvn < -1.2) {
        vehicle.damage = Math.min(100, vehicle.damage + -rvn * 1.2);
        shake = Math.max(shake, Math.min(1, -rvn * 0.07));
        c.v *= c.racer ? 0.9 : 0.82;
        // push the other car sideways
        const lx = Math.cos(c.hd);
        const lz = -Math.sin(c.hd);
        const push = -(nx * lx + nz * lz) * 0.35;
        c.lat = clamp(c.lat + push, -3.6, 3.6);
        c.latTarget = c.racer ? c.latTarget : c.lane;
      }
    }
  }
}

function syncCarMesh(dt) {
  const g = carMesh.group;
  g.position.set(vehicle.x, vehicle.y, vehicle.z);
  g.rotation.y = vehicle.heading;

  // body roll and pitch (visual)
  const targetRoll = clamp(vehicle.ay * 0.011, -0.085, 0.085);
  const targetPitch = clamp(-vehicle.ax * 0.007, -0.045, 0.06);
  const k = Math.min(1, dt * 9);
  carMesh.body.rotation.z += (targetRoll - carMesh.body.rotation.z) * k;
  carMesh.body.rotation.x += (targetPitch - carMesh.body.rotation.x) * k;

  for (const w of carMesh.wheels) {
    if (w.front) w.pivot.rotation.y = vehicle.steer;
    w.spin.rotation.x = vehicle.wheelSpin;
  }
  const braking = state === 'finished' || (state === 'playing' && (keys.down || keys.hand));
  carMesh.tailMat.emissiveIntensity = braking ? 3.2 : 0.7;
}

function updateCamera(dt) {
  if (state === 'menu') {
    orbitT += dt * 0.24;
    const r = 8.4;
    camPos.set(vehicle.x + Math.sin(orbitT) * r, vehicle.y + 2.5, vehicle.z + Math.cos(orbitT) * r);
    camLook.set(vehicle.x, vehicle.y + 0.72, vehicle.z);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    if (Math.abs(camera.fov - 48) > 0.05) {
      camera.fov = 48;
      camera.updateProjectionMatrix();
    }
    return;
  }

  const fx = Math.sin(vehicle.heading);
  const fz = Math.cos(vehicle.heading);
  const sp = vehicle.speed;
  let fovT = 60;

  if (camMode === 0) {
    tmpV.set(vehicle.x - fx * (6.4 + sp * 0.04), vehicle.y + 2.15, vehicle.z - fz * (6.4 + sp * 0.04));
    tmpL.set(vehicle.x + fx * 4.5, vehicle.y + 1.15, vehicle.z + fz * 4.5);
    fovT = 60 + Math.min(22, sp * 0.32);
  } else if (camMode === 1) {
    tmpV.set(vehicle.x - fx * (3.7 + sp * 0.025), vehicle.y + 1.4, vehicle.z - fz * (3.7 + sp * 0.025));
    tmpL.set(vehicle.x + fx * 6, vehicle.y + 1.05, vehicle.z + fz * 6);
    fovT = 62 + Math.min(22, sp * 0.3);
  } else {
    // hood / cockpit
    tmpV.set(vehicle.x + fx * 1.0, vehicle.y + 1.22 + Math.sin(pitch) * 1.0, vehicle.z + fz * 1.0);
    tmpL.set(vehicle.x + fx * 30, vehicle.y + 0.5 + Math.sin(pitch) * 29, vehicle.z + fz * 30);
    camPos.copy(tmpV);
    camLook.copy(tmpL);
    camInit = true;
    fovT = 66 + Math.min(20, sp * 0.26);
  }

  if (camMode !== 2) {
    if (!camInit) {
      camPos.copy(tmpV);
      camLook.copy(tmpL);
      camInit = true;
    }
    camPos.lerp(tmpV, 1 - Math.exp(-dt * 5.5));
    camLook.lerp(tmpL, 1 - Math.exp(-dt * 9));
  }

  shake = Math.max(0, shake - dt * 2.0);
  const sx = (Math.random() - 0.5) * shake * 0.35;
  const sy = (Math.random() - 0.5) * shake * 0.25;
  camera.position.set(camPos.x + sx, camPos.y + sy, camPos.z + sx);
  camera.lookAt(camLook.x, camLook.y + sy, camLook.z);

  camera.fov += (fovT - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();
}

function sectionInfo(s) {
  const idx = clamp(Math.floor((s / ROAD_LENGTH) * 6), 0, 5);
  return SECTIONS[idx];
}

function step(dt) {
  acc += dt;
  let guard = 0;
  while (acc >= H && guard++ < 12) {
    physicsStep(H);
    acc -= H;
  }
  if (acc > H) acc = 0;

  opponents.update(dt, proj.s, raceTime, cfg.mode === 'free', sFinish);
  for (const c of opponents.cars) {
    const p = c;
    c.dxDir = Math.sin(c.hd) * (p.v >= 0 ? 1 : -1);
    c.dzDir = Math.cos(c.hd) * (p.v >= 0 ? 1 : -1);
    c.lane = p.lane;
  }
  handleCrashes();
  proj = road.project(vehicle.x, vehicle.z, hint);
  hint = proj.i;
  vehicle.y = proj.y;

  if (state === 'playing') {
    runTime += dt;
    if (cfg.mode === 'race') raceTime += dt;
    if (cfg.mode === 'trial') {
      const total = sFinish - sStart;
      while (splitsDone < 5 && proj.s >= sStart + (total * (splitsDone + 1)) / 6) {
        splits.push(runTime);
        splitsDone++;
        hud.toast(`القطاع ${splitsDone} · ${fmtTime(runTime)}`);
      }
    }
    if (cfg.mode !== 'free' && proj.s >= sFinish) finishRun();
  }

  syncCarMesh(dt);
  updateCamera(dt);
  updateHud();
}

function updateHud() {
  const s = proj.s;
  const sec = sectionInfo(s);
  let progress, progressLabel, sub, timeShown, isBest = false;

  if (cfg.mode === 'free') {
    progress = s / ROAD_LENGTH;
    progressLabel = `${sec.ar} · ${(s / 1000).toFixed(1)} من 8.0 كم`;
    sub = sec.it;
    timeShown = runTime;
  } else {
    progress = (s - sStart) / (sFinish - sStart);
    progressLabel = `${sec.ar} · ${Math.round(clamp(progress, 0, 1) * 100)}% · متبقي ${Math.max(0, (sFinish - s) / 1000).toFixed(1)} كم`;
    timeShown = runTime;
    if (cfg.mode === 'trial') {
      sub = best != null ? `أفضل: ${fmtTime(best)}` : 'بدون رقم سابق';
    } else {
      const pos = 1 + opponents.cars.filter((c) => c.racer && c.s > s).length;
      sub = `المركز ${pos} من 6`;
    }
  }

  const dots = opponents.cars.map((c) => ({ x: c.x, z: c.z, racer: c.racer }));
  hud.update({
    speed: vehicle.speed * 3.6,
    rpm: vehicle.rpm,
    redline: CARS[cfg.car].redline,
    gear: vehicle.gearLabel,
    time: timeShown,
    best: isBest,
    sub,
    progress,
    progressLabel,
    damage: vehicle.damage,
    player: { x: vehicle.x, z: vehicle.z, hd: vehicle.heading },
    dots,
  });
}

// ------------------------------------------------------------------ main loop
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.0005, (now - lastT) / 1000));
  lastT = now;

  if (state === 'playing' || state === 'finished') {
    step(dt);
  } else if (state === 'menu') {
    syncCarMesh(dt);
    updateCamera(dt);
  } else if (state === 'paused') {
    if (camMode !== 2) updateCamera(0.0001);
  }

  focus.set(vehicle.x, vehicle.y, vehicle.z);
  world.update(dt, camera, focus);
  audio.update(vehicle.rpm, vehicle.throttle, vehicle.slide, vehicle.speed, state === 'playing' || state === 'finished');
  renderer.render(scene, camera);
}

// ------------------------------------------------------------------ boot
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

$('start-btn').addEventListener('click', () => {
  if (state === 'paused' && !needRestart) resume();
  else startRun();
});

buildMenu();
applyWeather(cfg.weather);
orbitPlace();
refreshMenu();
requestAnimationFrame(frame);

// expose a small debug handle (used for quick automated checks)
window.__strada = {
  get state() { return state; },
  get vehicle() { return vehicle; },
  get proj() { return proj; },
  get opponents() { return opponents; },
  cfg,
  keys,
  startRun,
  road,
  place: (s, lat = -2.2) => { placePlayer(s, lat); camInit = false; },
  setCam: (m) => { camMode = m; camInit = false; },
  placeAndGo: (s, lat, speed) => { placePlayer(s, lat); vehicle.vx = speed; camInit = false; },
};
