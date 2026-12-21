// Car catalogue and procedural 3D car models (no external assets).
import * as THREE from 'three';

export const PAINTS = [
  { name: 'أحمر', hex: 0xb0121b },
  { name: 'أصفر', hex: 0xe9b113 },
  { name: 'أزرق', hex: 0x163a8a },
  { name: 'أبيض', hex: 0xe8ebef },
  { name: 'أخضر', hex: 0x1c6a45 },
  { name: 'فضي', hex: 0x7a818a },
  { name: 'برتقالي', hex: 0xe2601a },
  { name: 'أسود', hex: 0x15171c },
];

export const CARS = [
  {
    id: 'aurora',
    name: 'Aurora 6S',
    ar: 'أورورا 6S',
    desc: 'محرك مسطح سداسي الأسطوانات · توربو مزدوج',
    hp: 518,
    mass: 1470,
    power: 386000,
    peakRpm: 6500,
    redline: 7800,
    idle: 950,
    launchRpm: 3400,
    gears: [3.4, 2.15, 1.56, 1.22, 1.0, 0.86],
    final: 4.1,
    wheelR: 0.345,
    grip: 1.28,
    brake: 20000,
    front: 1.28,
    rear: 1.34,
    cgH: 0.44,
    drag: 0.43,
    downforce: 0.95,
    lag: 0.22,
    wing: true,
  },
  {
    id: 'falco',
    name: 'Falco V10',
    ar: 'فالكو V10',
    desc: 'عشر أسطوانات · سحب طبيعي · صوت صارخ',
    hp: 563,
    mass: 1510,
    power: 420000,
    peakRpm: 7900,
    redline: 8600,
    idle: 1000,
    launchRpm: 4200,
    gears: [3.3, 2.1, 1.55, 1.24, 1.02, 0.86, 0.8],
    final: 4.2,
    wheelR: 0.345,
    grip: 1.32,
    brake: 21000,
    front: 1.3,
    rear: 1.36,
    cgH: 0.42,
    drag: 0.45,
    downforce: 1.15,
    lag: 0.05,
    wing: true,
  },
  {
    id: 'stelvio',
    name: 'Stelvio 82',
    ar: 'ستلفيو 82',
    desc: 'ست أسطوانات توربو · كلاسيكية خفيفة',
    hp: 296,
    mass: 1190,
    power: 221000,
    peakRpm: 6000,
    redline: 7200,
    idle: 900,
    launchRpm: 3000,
    gears: [3.4, 2.05, 1.36, 1.0, 0.82],
    final: 3.9,
    wheelR: 0.33,
    grip: 1.12,
    brake: 16500,
    front: 1.18,
    rear: 1.24,
    cgH: 0.47,
    drag: 0.5,
    downforce: 0.25,
    lag: 0.45,
    wing: false,
  },
];

export function topSpeedKmh(spec) {
  const wheelRpm = spec.redline / (spec.final * spec.gears[spec.gears.length - 1]);
  return (wheelRpm / 60) * 2 * Math.PI * spec.wheelR * 3.6;
}

// ---------- mesh helpers ----------

function frustumGeometry(bw, bd, tw, td, h, tz) {
  const x0 = bw / 2;
  const z0 = bd / 2;
  const x1 = tw / 2;
  const z1 = td / 2;
  const v = [
    -x0, 0, z0, x0, 0, z0, x0, 0, -z0, -x0, 0, -z0,
    -x1, h, z1 + tz, x1, h, z1 + tz, x1, h, -z1 + tz, -x1, h, -z1 + tz,
  ];
  const idx = [
    0, 1, 5, 0, 5, 4, // +Z (front)
    1, 2, 6, 1, 6, 5, // +X
    2, 3, 7, 2, 7, 6, // -Z (rear)
    3, 0, 4, 3, 4, 7, // -X
    4, 5, 6, 4, 6, 7, // top
    0, 1, 2, 0, 2, 3, // bottom
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function addBox(parent, w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// Local space: +Z = forward, +X = left, +Y = up. Origin at ground level.
export function buildCarMesh(spec, paintHex) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const paintMat = new THREE.MeshStandardMaterial({ color: paintHex, metalness: 0.5, roughness: 0.3 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x14161a, metalness: 0.35, roughness: 0.65 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b121b, metalness: 0.9, roughness: 0.08, side: THREE.DoubleSide,
  });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xc2c8d0, metalness: 0.9, roughness: 0.25 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.92 });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff6dd, emissive: 0xfff0c0, emissiveIntensity: 1.6, roughness: 0.3,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x4a0606, emissive: 0xff2212, emissiveIntensity: 0.7, roughness: 0.4,
  });

  const L = 4.35;
  const W = 1.86;

  // main tub
  addBox(body, W, 0.46, L, 0, 0.53, 0, paintMat);
  // side skirts / lower body
  addBox(body, W - 0.1, 0.22, L - 0.35, 0, 0.26, 0, darkMat);
  // hood
  addBox(body, W - 0.16, 0.1, 1.2, 0, 0.8, 1.5, paintMat);
  // rear deck
  addBox(body, W - 0.12, 0.1, 0.85, 0, 0.8, -1.72, paintMat);

  // greenhouse (glass) + painted roof
  const cabin = new THREE.Mesh(frustumGeometry(1.74, 2.3, 1.26, 1.3, 0.5, -0.32), glassMat);
  cabin.position.set(0, 0.76, -0.28);
  body.add(cabin);
  addBox(body, 1.28, 0.055, 1.32, 0, 1.275, -0.6, paintMat);
  // pillars
  addBox(body, 0.06, 0.48, 0.08, 0.77, 1.02, 0.72, paintMat).rotation.x = -0.7;
  addBox(body, 0.06, 0.48, 0.08, -0.77, 1.02, 0.72, paintMat).rotation.x = -0.7;

  // front splitter and rear diffuser
  addBox(body, 1.94, 0.08, 0.36, 0, 0.25, L / 2 - 0.06, darkMat);
  addBox(body, 1.82, 0.14, 0.32, 0, 0.28, -L / 2 + 0.06, darkMat);
  // grille
  addBox(body, 1.0, 0.16, 0.05, 0, 0.5, L / 2 + 0.01, darkMat);

  // mirrors
  addBox(body, 0.2, 0.09, 0.12, 0.98, 0.92, 0.5, paintMat);
  addBox(body, 0.2, 0.09, 0.12, -0.98, 0.92, 0.5, paintMat);

  // lights
  addBox(body, 0.46, 0.09, 0.05, 0.58, 0.66, L / 2 + 0.005, headMat);
  addBox(body, 0.46, 0.09, 0.05, -0.58, 0.66, L / 2 + 0.005, headMat);
  addBox(body, 0.52, 0.085, 0.05, 0.56, 0.7, -L / 2 - 0.005, tailMat);
  addBox(body, 0.52, 0.085, 0.05, -0.56, 0.7, -L / 2 - 0.005, tailMat);

  // rear wing
  if (spec.wing) {
    addBox(body, 0.05, 0.24, 0.14, 0.62, 0.94, -1.95, darkMat);
    addBox(body, 0.05, 0.24, 0.14, -0.62, 0.94, -1.95, darkMat);
    addBox(body, 1.76, 0.045, 0.38, 0, 1.09, -2.02, darkMat);
  }
  // exhausts
  const ex = new THREE.CylinderGeometry(0.055, 0.055, 0.16, 8);
  ex.rotateX(Math.PI / 2);
  for (const sx of [-0.3, 0.3]) {
    const m = new THREE.Mesh(ex, rimMat);
    m.position.set(sx, 0.31, -L / 2 - 0.02);
    body.add(m);
  }

  // ---- wheels ----
  const tireGeo = new THREE.CylinderGeometry(spec.wheelR, spec.wheelR, 0.27, 18);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(spec.wheelR * 0.62, spec.wheelR * 0.62, 0.285, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(spec.wheelR * 0.2, spec.wheelR * 0.2, 0.3, 8);
  hubGeo.rotateZ(Math.PI / 2);

  const wheels = [];
  const defs = [
    [0.86, 1.34, true],
    [-0.86, 1.34, true],
    [0.86, -1.36, false],
    [-0.86, -1.36, false],
  ];
  for (const [wx, wz, frontWheel] of defs) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, spec.wheelR, wz);
    const spin = new THREE.Group();
    pivot.add(spin);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    const hub = new THREE.Mesh(hubGeo, darkMat);
    spin.add(tire, rim, hub);
    group.add(pivot);
    wheels.push({ pivot, spin, front: frontWheel });
  }

  group.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });

  return {
    group,
    body,
    wheels,
    paintMat,
    tailMat,
    headMat,
    setPaint(hex) {
      paintMat.color.setHex(hex);
    },
    setLights(on) {
      headMat.emissiveIntensity = on ? 3.2 : 1.2;
    },
  };
}
