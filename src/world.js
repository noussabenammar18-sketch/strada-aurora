// World: sky, terrain, road surface, rails, trees, villages, lake, sea, lighthouse, weather.
import * as THREE from 'three';
import { ROAD_HALF } from './road.js';

export const WEATHER = {
  clear: {
    top: 0x2c6bd6, mid: 0xa9d3ff, bottom: 0xeaf3ff, fog: 0xc9dcf2, fogNear: 220, fogFar: 2500,
    sun: 0xfff3de, sunI: 3.1, sunDir: [-0.42, 0.72, 0.36],
    hemiSky: 0xbfd8ff, hemiGround: 0x4a5a3a, hemiI: 1.15, exposure: 1.0, rain: 0, roadRough: 0.9, night: 0,
  },
  sunset: {
    top: 0x1c2a5e, mid: 0xff8a4c, bottom: 0xffcf99, fog: 0xee9a70, fogNear: 110, fogFar: 1600,
    sun: 0xffb06a, sunI: 2.7, sunDir: [-0.86, 0.2, 0.42],
    hemiSky: 0xffb48a, hemiGround: 0x3a2a3a, hemiI: 0.8, exposure: 1.05, rain: 0, roadRough: 0.78, night: 1,
  },
  rain: {
    top: 0x6d7f95, mid: 0xb6c2ce, bottom: 0xdde4ea, fog: 0xaebac6, fogNear: 40, fogFar: 460,
    sun: 0xe6edf5, sunI: 2.4, sunDir: [-0.3, 0.9, 0.2],
    hemiSky: 0xccd7e2, hemiGround: 0x555d62, hemiI: 2.2, exposure: 1.22, rain: 1, roadRough: 0.26, night: 1,
  },
  fog: {
    top: 0xa7b8ca, mid: 0xcfdae4, bottom: 0xe4ebf1, fog: 0xccd7e2, fogNear: 12, fogFar: 190,
    sun: 0xffffff, sunI: 1.7, sunDir: [-0.3, 0.82, 0.3],
    hemiSky: 0xdfe7ef, hemiGround: 0x666d6b, hemiI: 1.6, exposure: 1.02, rain: 0, roadRough: 0.85, night: 1,
  },
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------- deterministic value noise ----------------
function hash2(x, z) {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function vnoise(x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  return lerp(
    lerp(hash2(xi, zi), hash2(xi + 1, zi), u),
    lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u),
    v
  );
}
function fbm(x, z) {
  return vnoise(x / 260, z / 260) * 0.6 + vnoise(x / 110, z / 110) * 0.28 + vnoise(x / 45, z / 45) * 0.12;
}

// ---------------- textures ----------------
function asphaltTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#3b3e44';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 40 + Math.floor(Math.random() * 50);
    g.fillStyle = `rgba(${v},${v + 2},${v + 6},${0.15 + Math.random() * 0.35})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5);
  }
  // faint tire wear bands
  for (const bx of [70, 186]) {
    const grad = g.createLinearGradient(bx - 22, 0, bx + 22, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0.18)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(bx - 22, 0, 44, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function windowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  for (let r = 0; r < 3; r++) {
    for (let q = 0; q < 4; q++) {
      g.fillStyle = Math.random() < 0.3 ? '#e8c27a' : '#3a4756';
      g.fillRect(10 + q * 30, 16 + r * 40, 16, 22);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------- geometry helpers ----------------
function ribbonGeometry(road, latL, latR, yOff, sStart = 0, sEnd = road.L, uvScale = 1 / 6) {
  const pos = [];
  const uv = [];
  const idx = [];
  const S = road.samples;
  let prev = -1;
  let n = 0;
  for (let i = 0; i < S.length; i++) {
    const p = S[i];
    if (p.s < sStart || p.s > sEnd) continue;
    const lx = Math.cos(p.hd);
    const lz = -Math.sin(p.hd);
    pos.push(p.x + lx * latL, p.y + yOff, p.z + lz * latL, p.x + lx * latR, p.y + yOff, p.z + lz * latR);
    uv.push(0, p.s * uvScale, 1, p.s * uvScale);
    if (prev >= 0) {
      const a = prev * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    prev = n++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function dashesGeometry(road, latL, latR, yOff, dash = 4.5, gap = 9.5) {
  const pos = [];
  const idx = [];
  const S = road.samples;
  let v = 0;
  for (let i = 0; i < S.length - 1; i++) {
    const p = S[i];
    if (p.s % (dash + gap) > dash) continue;
    const q = S[i + 1];
    for (const r of [p, q]) {
      const lx = Math.cos(r.hd);
      const lz = -Math.sin(r.hd);
      pos.push(r.x + lx * latL, r.y + yOff, r.z + lz * latL, r.x + lx * latR, r.y + yOff, r.z + lz * latR);
    }
    idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    v += 4;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function railGeometry(road, lat, y0, y1) {
  const pos = [];
  const idx = [];
  const S = road.samples;
  let prev = -1;
  let n = 0;
  for (let i = 0; i < S.length; i++) {
    const p = S[i];
    const lx = Math.cos(p.hd);
    const lz = -Math.sin(p.hd);
    pos.push(p.x + lx * lat, p.y + y0, p.z + lz * lat, p.x + lx * lat, p.y + y1, p.z + lz * lat);
    if (prev >= 0) {
      const a = prev * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    prev = n++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ============================================================================
export function createWorld(road, scene) {
  const group = new THREE.Group();
  scene.add(group);

  // ---------- sky dome ----------
  const skyUniforms = {
    top: { value: new THREE.Color() },
    mid: { value: new THREE.Color() },
    bottom: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sunColor: { value: new THREE.Color() },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(4000, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 mid; uniform vec3 bottom;
        uniform vec3 sunDir; uniform vec3 sunColor;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.25, 1.0);
          vec3 c = mix(mid, top, smoothstep(0.0, 0.6, h));
          c = mix(bottom, c, smoothstep(-0.1, 0.03, h));
          float sd = max(dot(d, normalize(sunDir)), 0.0);
          c += sunColor * (pow(sd, 700.0) * 2.4 + pow(sd, 10.0) * 0.32);
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
  );
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  // ---------- lights ----------
  scene.fog = new THREE.Fog(0xc9dcf2, 180, 1900);
  const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a5a3a, 1.15);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff3de, 3.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -55;
  sun.shadow.camera.right = 55;
  sun.shadow.camera.top = 55;
  sun.shadow.camera.bottom = -55;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 320;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);

  // ---------- key locations ----------
  const s0 = road.samples[0];
  const sEnd = road.samples[road.samples.length - 1];
  const LAKE_Y = 80;
  const lakeCenter = { x: s0.x + 660, z: s0.z + 130 };
  const SEA_Y = 4;
  const seaCenter = { x: sEnd.x + sEnd.dx * 1750, z: sEnd.z + sEnd.dz * 1750 };

  // ---------- terrain ----------
  const coarse = [];
  for (let i = 0; i < road.samples.length; i += 14) coarse.push(road.samples[i]);

  function terrainBase(x, z) {
    return 22 + fbm(x, z) * 150;
  }

  function terrainHeightAt(x, z) {
    let best = coarse[0];
    let bd = Infinity;
    for (let i = 0; i < coarse.length; i++) {
      const p = coarse[i];
      const dx = x - p.x;
      const dz = z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    const d = Math.sqrt(bd);
    let h = terrainBase(x, z);
    const ds = Math.hypot(x - seaCenter.x, z - seaCenter.z);
    if (ds < 1500) h = Math.min(h, 4 + (ds / 1500) * 34);
    const dl = Math.hypot(x - lakeCenter.x, z - lakeCenter.z);
    if (dl < 580) h = Math.min(h, LAKE_Y - 3 + (dl / 580) * 4);
    const shoulder = Math.max(0, d - ROAD_HALF - 1.2);
    const target = best.y - 0.35 - shoulder * 0.16 - shoulder * shoulder * 0.0012;
    const t = smoothstep(52, 10, d);
    h = h + (target - h) * t;
    if (d < 16) h = Math.min(h, target + 0.4);
    return h;
  }

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of road.samples) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const MARGIN = 640;
  minX -= MARGIN; maxX += MARGIN; minZ -= MARGIN; maxZ += MARGIN;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const CELL = Math.max(24, Math.sqrt((spanX * spanZ) / 24000));
  const cols = Math.ceil(spanX / CELL);
  const rows = Math.ceil(spanZ / CELL);

  {
    const vx = new Float32Array((cols + 1) * (rows + 1));
    const vy = new Float32Array((cols + 1) * (rows + 1));
    const vz = new Float32Array((cols + 1) * (rows + 1));
    const hs = new Float32Array((cols + 1) * (rows + 1));
    let k = 0;
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const x = minX + c * CELL;
        const z = minZ + r * CELL;
        const h = terrainHeightAt(x, z);
        vx[k] = x; vy[k] = h; vz[k] = z; hs[k] = h;
        k++;
      }
    }
    const pos = new Float32Array(k * 3);
    for (let i = 0; i < k; i++) {
      pos[i * 3] = vx[i];
      pos[i * 3 + 1] = vy[i];
      pos[i * 3 + 2] = vz[i];
    }
    const idx = new Uint32Array(cols * rows * 6);
    let t = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c;
        const b = a + 1;
        const d = a + cols + 1;
        const e = d + 1;
        idx[t++] = a; idx[t++] = d; idx[t++] = b;
        idx[t++] = b; idx[t++] = d; idx[t++] = e;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();

    const nrm = geo.getAttribute('normal');
    const col = new Float32Array(k * 3);
    const cGrass = new THREE.Color(0x4d6c39);
    const cGrass2 = new THREE.Color(0x71894b);
    const cRock = new THREE.Color(0x7d7a72);
    const cSnow = new THREE.Color(0xf0f3f6);
    const cSand = new THREE.Color(0xc7b487);
    const tmp = new THREE.Color();
    for (let i = 0; i < k; i++) {
      const h = hs[i];
      const slope = 1 - nrm.getY(i);
      tmp.copy(cGrass).lerp(cGrass2, vnoise(vx[i] / 38, vz[i] / 38));
      const rockF = smoothstep(0.16, 0.42, slope);
      tmp.lerp(cRock, rockF);
      if (h > 132) tmp.lerp(cSnow, smoothstep(132, 172, h) * (1 - rockF * 0.5));
      if (h < 8) tmp.lerp(cSand, smoothstep(8, 3, h));
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const terrain = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 })
    );
    group.add(terrain);
  }

  // ---------- road surface ----------
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTexture(),
    roughness: 0.9,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const roadMesh = new THREE.Mesh(ribbonGeometry(road, ROAD_HALF, -ROAD_HALF, 0.02), roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  const lineMat = new THREE.MeshStandardMaterial({
    color: 0xf2f2ee, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const edgeL = new THREE.Mesh(ribbonGeometry(road, ROAD_HALF - 0.3, ROAD_HALF - 0.46, 0.035), lineMat);
  const edgeR = new THREE.Mesh(ribbonGeometry(road, -ROAD_HALF + 0.46, -ROAD_HALF + 0.3, 0.035), lineMat);
  const centre = new THREE.Mesh(dashesGeometry(road, 0.085, -0.085, 0.035), lineMat);
  group.add(edgeL, edgeR, centre);

  // ---------- guard rails ----------
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xd6dbe1, metalness: 0.15, roughness: 0.6, side: THREE.DoubleSide,
    emissive: 0x34383d, emissiveIntensity: 0.55,
  });
  const railL = new THREE.Mesh(railGeometry(road, ROAD_HALF + 0.55, 0.12, 0.86), railMat);
  const railR = new THREE.Mesh(railGeometry(road, -ROAD_HALF - 0.55, 0.12, 0.86), railMat);
  group.add(railL, railR);

  // ---------- lake and sea ----------
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2c6c96, metalness: 0.35, roughness: 0.18 });
  const lake = new THREE.Mesh(new THREE.CircleGeometry(470, 48), waterMat);
  waterMat.color.setHex(0x2f7aa6);
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(lakeCenter.x, LAKE_Y, lakeCenter.z);
  group.add(lake);

  const seaMat = new THREE.MeshStandardMaterial({ color: 0x1d5c85, metalness: 0.35, roughness: 0.2 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(seaCenter.x, SEA_Y, seaCenter.z);
  group.add(sea);

  // ---------- trees (instanced) ----------
  let seed = 1337;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  {
    const COUNT = 1500;
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.7, 5);
    trunkGeo.translate(0, 0.85, 0);
    const leafGeo = new THREE.ConeGeometry(1.55, 4.6, 6);
    leafGeo.translate(0, 3.9, 0);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x234c2b, roughness: 0.95, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.95 });
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, COUNT);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, COUNT);
    leaves.castShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const sc = new THREE.Vector3();
    const pos = new THREE.Vector3();
    let placed = 0;
    let tries = 0;
    const colorTint = new THREE.Color();
    while (placed < COUNT && tries < COUNT * 4) {
      tries++;
      const s = rnd() * road.L;
      const p = road.pointAt(s);
      const side = rnd() < 0.5 ? 1 : -1;
      const lat = side * (9.5 + rnd() * rnd() * 70);
      const x = p.x + Math.cos(p.hd) * lat + (rnd() - 0.5) * 8;
      const z = p.z - Math.sin(p.hd) * lat + (rnd() - 0.5) * 8;
      const y = terrainHeightAt(x, z);
      if (y < 84 && Math.hypot(x - lakeCenter.x, z - lakeCenter.z) < 640) continue;
      if (Math.hypot(x - seaCenter.x, z - seaCenter.z) < 1250) continue;
      const scl = 0.75 + rnd() * 1.05;
      q.setFromAxisAngle(up, rnd() * Math.PI * 2);
      sc.set(scl, scl * (0.85 + rnd() * 0.35), scl);
      pos.set(x, y - 0.25, z);
      m.compose(pos, q, sc);
      leaves.setMatrixAt(placed, m);
      trunks.setMatrixAt(placed, m);
      colorTint.setHSL(0.31 + rnd() * 0.06, 0.38 + rnd() * 0.18, 0.2 + rnd() * 0.12);
      leaves.setColorAt(placed, colorTint);
      placed++;
    }
    leaves.count = placed;
    trunks.count = placed;
    leaves.instanceMatrix.needsUpdate = true;
    trunks.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    leaves.frustumCulled = false;
    trunks.frustumCulled = false;
    group.add(leaves, trunks);
  }

  // ---------- villages ----------
  {
    const winTex = windowTexture();
    const palette = [0xe9dcc2, 0xdcb992, 0xf1e3cb, 0xcf9670, 0xe6caa8, 0xd8c6a6];
    const roofPalette = [0xa4513a, 0x8e4634, 0xb35c3f, 0x7a4a3c];
    const clusters = [
      { t: 0.3, n: 6 },
      { t: 0.52, n: 8 },
      { t: 0.8, n: 7 },
      { t: 0.975, n: 12 },
    ];
    for (const cl of clusters) {
      for (let i = 0; i < cl.n; i++) {
        const s = clamp((cl.t + (rnd() - 0.5) * 0.05) * road.L, 80, road.L - 90);
        const p = road.pointAt(s);
        const side = rnd() < 0.5 ? 1 : -1;
        const lat = side * (13 + rnd() * 30);
        const x = p.x + Math.cos(p.hd) * lat;
        const z = p.z - Math.sin(p.hd) * lat;
        const y = terrainHeightAt(x, z);
        if (Math.hypot(x - lakeCenter.x, z - lakeCenter.z) < 640) continue;
        if (y < 8) continue;
        const w = 6 + rnd() * 6;
        const d = 6 + rnd() * 5;
        const h = 5.5 + rnd() * 6.5;
        const wallMat = new THREE.MeshStandardMaterial({
          color: palette[Math.floor(rnd() * palette.length)], map: winTex, roughness: 0.9,
        });
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
        b.position.set(x, y + h / 2 - 1.7, z);
        b.rotation.y = -p.hd + (rnd() - 0.5) * 0.3;
        b.castShadow = true;
        group.add(b);
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(Math.max(w, d) * 0.76, 2.4 + rnd() * 1.2, 4),
          new THREE.MeshStandardMaterial({ color: roofPalette[Math.floor(rnd() * roofPalette.length)], roughness: 0.9, flatShading: true })
        );
        roof.position.set(x, y + h - 1.7 + 1.2, z);
        roof.rotation.y = b.rotation.y + Math.PI / 4;
        roof.castShadow = true;
        group.add(roof);
      }
    }
  }

  // ---------- finish arch ----------
  const finishS = road.L - 30;
  {
    const fp = road.pointAt(finishS);
    const lx = Math.cos(fp.hd);
    const lz = -Math.sin(fp.hd);
    const archMat = new THREE.MeshStandardMaterial({ color: 0xbf2f24, roughness: 0.6 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.7 });
    for (const side of [1, -1]) {
      const off = side * (ROAD_HALF + 1.1);
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.7, 6.6, 0.7), pillarMat);
      pil.position.set(fp.x + lx * off, fp.y + 3.3, fp.z + lz * off);
      pil.rotation.y = fp.hd;
      pil.castShadow = true;
      group.add(pil);
    }
    const banner = new THREE.Mesh(new THREE.BoxGeometry(2 * ROAD_HALF + 2.9, 1.3, 0.5), archMat);
    banner.position.set(fp.x, fp.y + 6.2, fp.z);
    banner.rotation.y = fp.hd;
    banner.castShadow = true;
    group.add(banner);
    // white checker strips on the banner
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f4ee, roughness: 0.6 });
    for (let i = -4; i <= 4; i += 2) {
      const sq = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.32, 0.54), whiteMat);
      sq.position.set(
        fp.x + lx * (i * 1.1),
        fp.y + 6.2,
        fp.z + lz * (i * 1.1)
      );
      sq.rotation.y = fp.hd;
      group.add(sq);
    }
  }

  // ---------- lighthouse ----------
  {
    const lp = road.pointAt(road.L - 6);
    const lx = Math.cos(lp.hd);
    const lz = -Math.sin(lp.hd);
    const x = lp.x + lp.dx * 34 - lx * 24;
    const z = lp.z + lp.dz * 34 - lz * 24;
    const y = terrainHeightAt(x, z);
    const white = new THREE.MeshStandardMaterial({ color: 0xf1efe8, roughness: 0.8 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.75 });
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.5, 28, 16), white);
    tower.position.set(x, y + 14, z);
    tower.castShadow = true;
    group.add(tower);
    for (const [by, bh] of [[9, 3.4], [19, 3.4]]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(2.05 - (by / 28) * 0.6, 2.12 - (by / 28) * 0.6, bh, 16), red);
      band.position.set(x, y + by, z);
      group.add(band);
    }
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.5, 16), new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.6 }));
    gallery.position.set(x, y + 28.2, z);
    group.add(gallery);
    const lantern = new THREE.Mesh(
      new THREE.SphereGeometry(1.45, 14, 10),
      new THREE.MeshStandardMaterial({ color: 0xfff1c0, emissive: 0xffdf8a, emissiveIntensity: 3.2, roughness: 0.3 })
    );
    lantern.position.set(x, y + 29.7, z);
    group.add(lantern);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.6, 14), red);
    cap.position.set(x, y + 32.2, z);
    group.add(cap);
  }

  // ---------- far mountains (follow camera so they stay distant) ----------
  const backdrop = new THREE.Group();
  scene.add(backdrop);
  {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x5f6f80, roughness: 1, flatShading: true });
    const rockMat2 = new THREE.MeshStandardMaterial({ color: 0x6f7d7a, roughness: 1, flatShading: true });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 1, flatShading: true });
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + 0.2;
      const dist = 2050 + (i % 3) * 260;
      const r = 480 + ((i * 37) % 5) * 100;
      const h = 460 + ((i * 53) % 7) * 85;
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7, 1), i % 2 ? rockMat : rockMat2);
      m.position.set(Math.cos(ang) * dist, h / 2 - 30, Math.sin(ang) * dist);
      backdrop.add(m);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.3, h * 0.3, 7, 1), snowMat);
      cap.position.set(m.position.x, h * 0.85 - 30, m.position.z);
      backdrop.add(cap);
    }
  }

  // ---------- rain ----------
  const RAIN_COUNT = 1500;
  const rainPos = new Float32Array(RAIN_COUNT * 3);
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 70;
    rainPos[i * 3 + 1] = Math.random() * 30;
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 70;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.PointsMaterial({
    color: 0xdfeaf6, size: 0.07, transparent: true, opacity: 0.5, depthWrite: false, sizeAttenuation: true,
  });
  const rain = new THREE.Points(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);

  // ---------- weather ----------
  let current = null;
  const sunDir = new THREE.Vector3();

  function setWeather(name) {
    const w = WEATHER[name] || WEATHER.clear;
    current = w;
    skyUniforms.top.value.setHex(w.top);
    skyUniforms.mid.value.setHex(w.mid);
    skyUniforms.bottom.value.setHex(w.bottom);
    skyUniforms.sunColor.value.setHex(w.sun);
    sunDir.set(w.sunDir[0], w.sunDir[1], w.sunDir[2]).normalize();
    skyUniforms.sunDir.value.copy(sunDir);

    scene.fog.color.setHex(w.fog);
    scene.fog.near = w.fogNear;
    scene.fog.far = w.fogFar;
    sun.color.setHex(w.sun);
    sun.intensity = w.sunI;
    hemi.color.setHex(w.hemiSky);
    hemi.groundColor.setHex(w.hemiGround);
    hemi.intensity = w.hemiI;
    roadMat.roughness = w.roadRough;
    waterMat.roughness = w.rain ? 0.08 : 0.18;
    rain.visible = !!w.rain;
    if (w.rain) {
      scene.fog.far = w.fogFar;
    }
    return w;
  }

  // Sky sphere and far mountains follow the camera.
  function update(dt, camera, focus) {
    sky.position.copy(camera.position);
    backdrop.position.set(camera.position.x, 0, camera.position.z);

    sun.position.copy(focus).addScaledVector(sunDir, 140);
    sun.target.position.copy(focus);
    sun.target.updateMatrixWorld();

    if (rain.visible) {
      const p = rainGeo.getAttribute('position');
      const arr = p.array;
      for (let i = 0; i < RAIN_COUNT; i++) {
        let y = arr[i * 3 + 1] - 26 * dt;
        arr[i * 3] -= 4 * dt;
        if (y < 0) {
          y += 30;
          arr[i * 3] = (Math.random() - 0.5) * 70;
          arr[i * 3 + 2] = (Math.random() - 0.5) * 70;
        }
        arr[i * 3 + 1] = y;
      }
      p.needsUpdate = true;
      rain.position.set(camera.position.x, camera.position.y - 8, camera.position.z);
    }
  }

  return { group, sky, sun, hemi, roadMat, terrainHeightAt, setWeather, update, get weather() { return current; }, finishS };
}
