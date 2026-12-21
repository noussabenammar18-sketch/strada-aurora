// Road definition: a continuous Alpine road built from a curvature function.
// The same samples are used for the mesh, terrain fitting, physics projection and AI.

export const ROAD_STEP = 2;
export const ROAD_LENGTH = 8000;
export const ROAD_HALF = 5.2;

export const SECTIONS = [
  { it: 'Lago di Sera', ar: 'بحيرة سيرا', t: 0 / 6 },
  { it: 'Bosco Verde', ar: 'غابة بوسكو', t: 1 / 6 },
  { it: 'San Luca', ar: 'سان لوكا', t: 2 / 6 },
  { it: 'Val di Rocca', ar: 'وادي روكا', t: 3 / 6 },
  { it: 'Passo delle Aquile', ar: 'ممر النسور', t: 4 / 6 },
  { it: 'Costa d’Oro', ar: 'الساحل الذهبي', t: 5 / 6 },
];

// [position along road (m), curvature (rad/m), width (m)]
const HAIRPINS = [
  [700, 0.026, 30],
  [1500, -0.032, 26],
  [2350, 0.03, 26],
  [3200, -0.026, 32],
  [3950, 0.034, 24],
  [4700, -0.031, 28],
  [5600, 0.033, 25],
  [6350, -0.032, 26],
  [7080, 0.03, 28],
];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function roadY(s) {
  const u = clamp(s / ROAD_LENGTH, 0, 1);
  return (
    24 +
    64 * Math.pow(1 - u, 1.25) +
    22 * Math.pow(Math.sin(Math.PI * u), 2) +
    8 * Math.sin(s / 430 + 0.4) * Math.sin(Math.PI * u)
  );
}

export function buildRoad() {
  const L = ROAD_LENGTH;
  const step = ROAD_STEP;
  const N = Math.floor(L / step) + 1;
  const samples = new Array(N);

  let psi = 0; // heading: forward = (sin psi, cos psi)
  let x = 0;
  let z = 0;

  for (let i = 0; i < N; i++) {
    const s = i * step;

    let k =
      0.0052 * Math.sin(s / 165 + 0.4) +
      0.0072 * Math.sin(s / 370 + 1.7) +
      0.0082 * Math.sin(s / 700 + 3.0);
    for (const [hs, a, w] of HAIRPINS) {
      const d = (s - hs) / w;
      if (Math.abs(d) < 4) k += a * Math.exp(-d * d);
    }
    // gentle pull back to the main axis: keeps the road winding around one valley
    k += -0.013 * psi;

    samples[i] = {
      s,
      x,
      y: roadY(s),
      z,
      hd: psi,
      k,
      dx: Math.sin(psi),
      dz: Math.cos(psi),
    };

    psi += k * step;
    x += Math.sin(psi) * step;
    z += Math.cos(psi) * step;
  }

  function nearestIndex(xx, zz, i0, i1) {
    let best = i0;
    let bd = Infinity;
    for (let i = i0; i <= i1; i++) {
      const p = samples[i];
      const dx = xx - p.x;
      const dz = zz - p.z;
      const d = dx * dx + dz * dz;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return { i: best, d2: bd };
  }

  // Project a world position on the road. `hint` is the previous sample index.
  function project(xx, zz, hint) {
    let n0 = 0;
    let i0 = 0;
    let i1 = N - 1;
    if (hint != null) {
      i0 = Math.max(0, hint - 30);
      i1 = Math.min(N - 1, hint + 30);
    }
    let res = nearestIndex(xx, zz, i0, i1);
    if (hint != null && res.d2 > 45 * 45 && (res.i === i0 || res.i === i1)) {
      // lost: do a coarse global search, then refine around it
      let ci = 0;
      let cd = Infinity;
      for (let i = 0; i < N; i += 12) {
        const p = samples[i];
        const d = (xx - p.x) * (xx - p.x) + (zz - p.z) * (zz - p.z);
        if (d < cd) {
          cd = d;
          ci = i;
        }
      }
      res = nearestIndex(xx, zz, Math.max(0, ci - 14), Math.min(N - 1, ci + 14));
    }
    n0 = res.i;
    const p = samples[n0];
    const lx = Math.cos(p.hd);
    const lz = -Math.sin(p.hd);
    const lat = (xx - p.x) * lx + (zz - p.z) * lz;
    const along = (xx - p.x) * p.dx + (zz - p.z) * p.dz;

    let y = p.y;
    let k = p.k;
    let hd = p.hd;
    if (along >= 0 && n0 < N - 1) {
      const q = samples[n0 + 1];
      const t = clamp(along / step, 0, 1);
      y = lerp(p.y, q.y, t);
      k = lerp(p.k, q.k, t);
      hd = lerp(p.hd, q.hd, t);
    } else if (along < 0 && n0 > 0) {
      const q = samples[n0 - 1];
      const t = clamp(-along / step, 0, 1);
      y = lerp(p.y, q.y, t);
      k = lerp(p.k, q.k, t);
      hd = lerp(p.hd, q.hd, t);
    }

    return { i: n0, s: p.s + along, lat, y, dx: p.dx, dz: p.dz, hd, k };
  }

  // Interpolated road centre at arc length s (clamped to the road).
  function pointAt(s) {
    const f = clamp(s, 0, L) / step;
    const i = Math.min(N - 2, Math.floor(f));
    const t = f - i;
    const a = samples[i];
    const b = samples[i + 1];
    let d = b.hd - a.hd;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return {
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      z: lerp(a.z, b.z, t),
      hd: a.hd + d * t,
      k: lerp(a.k, b.k, t),
      dx: lerp(a.dx, b.dx, t),
      dz: lerp(a.dz, b.dz, t),
    };
  }

  // World position at arc length s and lateral offset (positive = left).
  function place(s, lat) {
    const p = pointAt(s);
    const lx = Math.cos(p.hd);
    const lz = -Math.sin(p.hd);
    return { x: p.x + lx * lat, y: p.y, z: p.z + lz * lat, hd: p.hd, dx: p.dx, dz: p.dz, k: p.k };
  }

  return { samples, N, L, step, half: ROAD_HALF, project, pointAt, place };
}
