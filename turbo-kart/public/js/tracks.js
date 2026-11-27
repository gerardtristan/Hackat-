// ============================================================
//  Circuitos: trazado (curva cerrada) + utilidades de geometría
// ============================================================
import * as THREE from 'three';

export const SAMPLES = 1000;   // puntos en los que se divide cada circuito
export const CHECKPOINTS = 20; // debe coincidir con server.js
export const LAPS = 3;         // debe coincidir con server.js
export const SEG = SAMPLES / CHECKPOINTS;

export const TRACKS = [
  {
    name: 'Valle Verde', theme: 'valley', desc: 'Bosque, horquilla y chicane', width: 18,
    points: [[-290, -60], [-290, 130], [-230, 200], [-150, 200], [-110, 140], [-60, 140], [-20, 205], [60, 205], [140, 205], [220, 205], [285, 170], [300, 110], [240, 60], [150, 60], [150, 0], [290, -20], [300, -130], [230, -200], [90, -200], [40, -130], [-10, -130], [-60, -200], [-220, -200]]
  },
  {
    name: 'Dunas Doradas', theme: 'desert', desc: 'Rectas largas y horquillas', width: 18,
    points: [[-310, -120], [-310, 140], [-250, 200], [-170, 170], [-170, 60], [-110, 20], [-50, 60], [-50, 170], [10, 210], [300, 210], [330, 150], [200, 135], [200, 45], [330, 20], [320, -150], [260, -210], [60, -210], [0, -150], [-60, -210], [-250, -210]]
  },
  {
    name: 'Pico Helado', theme: 'snow', desc: 'Eses técnicas bajo la nieve', width: 18,
    points: [[-280, -160], [-300, 20], [-250, 170], [-170, 200], [-110, 140], [-160, 80], [-100, 30], [0, 90], [60, 200], [200, 210], [280, 130], [200, 70], [290, 0], [290, -120], [210, -130], [130, -60], [40, -140], [50, -220], [-60, -225], [-160, -150]]
  },
  {
    name: 'Neón City', theme: 'city', desc: 'Calles nocturnas de 90 grados', width: 18,
    points: [[-280, -190], [-280, 190], [-160, 190], [-160, 90], [-60, 90], [-60, 190], [120, 190], [120, 100], [280, 100], [280, -60], [140, -60], [140, -190], [20, -190], [20, -90], [-120, -90], [-120, -190]]
  },
  {
    name: 'Volcán Infernal', theme: 'volcano', desc: 'Lava, saltos y curvas ciegas', width: 18,
    points: [[-270, -30], [-250, 140], [-150, 220], [-20, 180], [30, 230], [170, 230], [270, 150], [200, 80], [290, 0], [260, -140], [150, -120], [90, -210], [-30, -240], [-90, -160], [-160, -230], [-260, -170]]
  }
];

export function buildTrack(index) {
  const def = TRACKS[index];
  const W = def.width, H = W / 2, WALL = H + 6.5;
  const curve = new THREE.CatmullRomCurve3(def.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  const len = curve.getLength();
  const stepLen = len / SAMPLES;
  let pts = curve.getSpacedPoints(SAMPLES).slice(0, SAMPLES);
  // La salida se coloca al final de la recta más larga del circuito
  {
    const dir = i => { const a = pts[(i - 1 + SAMPLES) % SAMPLES], b = pts[(i + 1) % SAMPLES]; return Math.atan2(b.x - a.x, b.z - a.z); };
    const bend = i => { let d = dir((i + 8) % SAMPLES) - dir((i - 8 + SAMPLES) % SAMPLES); d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return Math.abs(d); };
    const straight = []; for (let i = 0; i < SAMPLES; i++) straight.push(bend(i) < 0.06);
    let first = straight.indexOf(false); if (first < 0) first = 0;
    let bestLen = 0, bestStart = 0, run = 0, runStart = 0;
    for (let k = 1; k <= SAMPLES; k++) {
      const i = (first + k) % SAMPLES;
      if (straight[i]) { if (run === 0) runStart = i; run++; if (run > bestLen) { bestLen = run; bestStart = runStart; } } else run = 0;
    }
    const start = (bestStart + Math.floor(bestLen * 0.6)) % SAMPLES;
    pts = [...pts.slice(start), ...pts.slice(0, start)];
    // tramos rectos (ya con el nuevo origen) para colocar rampas
    var runs = []; let r0 = -1;
    for (let k = 0; k <= SAMPLES; k++) {
      const i = (start + k) % SAMPLES, st = straight[i] && k < SAMPLES;
      if (st && r0 < 0) r0 = k; if (!st && r0 >= 0) { runs.push([r0, k - r0]); r0 = -1; }
    }
  }
  const tangents = [], rights = [], curv = [];
  for (let i = 0; i < SAMPLES; i++) {
    const a = pts[(i - 1 + SAMPLES) % SAMPLES], b = pts[(i + 1) % SAMPLES];
    const t = new THREE.Vector3().subVectors(b, a).normalize();
    tangents.push(t);
    rights.push(new THREE.Vector3(-t.z, 0, t.x));
  }
  // curvatura con signo (positivo = curva a la derecha)
  for (let i = 0; i < SAMPLES; i++) {
    const a = tangents[(i - 12 + SAMPLES) % SAMPLES], b = tangents[(i + 12) % SAMPLES];
    curv.push(Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z));
  }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }

  const out = { index, def, W, H, WALL, len, stepLen, pts, tangents, rights, curv, bounds: { minX, maxX, minZ, maxZ } };

  out.nearest = (x, z, hint = -1, win = 0) => {
    let best = 0, bd = Infinity;
    if (hint < 0 || win <= 0) {
      for (let i = 0; i < SAMPLES; i++) { const p = pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
    } else {
      for (let k = -win; k <= win; k++) { const i = (hint + k + SAMPLES) % SAMPLES, p = pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } }
      if (bd > 45 * 45) return out.nearest(x, z);
    }
    out._d = Math.sqrt(bd);
    return best;
  };
  out.lateral = (x, z, i) => (x - pts[i].x) * rights[i].x + (z - pts[i].z) * rights[i].z;
  out.point = (i, lat = 0) => { i = ((i % SAMPLES) + SAMPLES) % SAMPLES; const p = pts[i], r = rights[i]; return { x: p.x + r.x * lat, z: p.z + r.z * lat, rot: Math.atan2(tangents[i].x, tangents[i].z) }; };

  // Campo de distancias aproximado (para colocar decorado lejos de la pista rápidamente)
  const CELL = 6, X0 = -520, Z0 = -460, NX = 174, NZ = 154;
  const field = new Float32Array(NX * NZ), fieldIdx = new Int16Array(NX * NZ);
  for (let gx = 0; gx < NX; gx++) for (let gz = 0; gz < NZ; gz++) {
    const x = X0 + gx * CELL, z = Z0 + gz * CELL;
    let bd = Infinity, bi = 0;
    for (let i = 0; i < SAMPLES; i += 4) { const p = pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    field[gx * NZ + gz] = Math.sqrt(bd); fieldIdx[gx * NZ + gz] = bi;
  }
  out.nearIdxFast = (x, z) => {
    const gx = Math.round((x - X0) / CELL), gz = Math.round((z - Z0) / CELL);
    if (gx < 0 || gz < 0 || gx >= NX || gz >= NZ) return -1;
    let best = fieldIdx[gx * NZ + gz], bd = Infinity, b2 = best;
    for (let k = -4; k <= 4; k++) { const i = (best + k + SAMPLES) % SAMPLES, p = pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b2 = i; } }
    return b2;
  };
  out.dist = (x, z) => {
    const gx = Math.round((x - X0) / CELL), gz = Math.round((z - Z0) / CELL);
    if (gx < 0 || gz < 0 || gx >= NX || gz >= NZ) return 999;
    return field[gx * NZ + gz];
  };

  // ---------- Rampas: una de ala delta en la recta más larga (sin contar la salida) y dos de salto ----------
  const RL = Math.round(16 / stepLen); // longitud de la rampa (~16 m)
  // tramos casi rectos con el origen ya en la salida
  const runs2 = []; let r0 = -1;
  for (let i = 40; i <= SAMPLES - 60; i++) {
    const ok = i < SAMPLES - 60 && Math.abs(curv[i]) < 0.2;
    if (ok && r0 < 0) r0 = i; if (!ok && r0 >= 0) { runs2.push([r0, i - r0]); r0 = -1; }
  }
  runs2.sort((a, b) => b[1] - a[1]);
  const ramps = [];
  const clash = i => ramps.some(r => Math.abs(r.i0 - i) < 110);
  for (const [s0, len] of runs2) {
    if (ramps.length >= 3) break;
    if (len < RL + 8) continue;
    const i0 = s0 + 4; if (clash(i0)) continue;
    const glider = ramps.length === 0; // la recta más larga lleva el ala delta
    ramps.push({ type: glider ? 'glider' : 'jump', i0, i1: i0 + RL, h: glider ? 3.4 : 2.2, half: glider ? WALL : H + 1 });
  }
  out.ramps = ramps;

  // ---------- Vacíos: abismo tras la rampa del ala delta + precipicios en el exterior de curvas ----------
  const gaps = [], edges = [];
  for (const r of ramps) if (r.type === 'glider') {
    const g0 = r.i1 + 2, g1 = Math.min(SAMPLES - 25, g0 + Math.round(95 / stepLen));
    if (g1 - g0 > 20) gaps.push({ i0: g0, i1: g1 });
  }
  const busy = i => i < 60 || i > SAMPLES - 40 || ramps.some(r => i > r.i0 - 60 && i < r.i1 + 60) || gaps.some(g => i > g.i0 - 60 && i < g.i1 + 60) || edges.some(e => Math.abs((e.i0 + e.i1) / 2 - i) < 140);
  const peaks = [];
  for (let i = 0; i < SAMPLES; i++) { const c = Math.abs(curv[i]); if (c > 0.75 && c >= Math.abs(curv[(i + 1) % SAMPLES]) && c >= Math.abs(curv[(i - 1 + SAMPLES) % SAMPLES])) peaks.push([i, c]); }
  peaks.sort((a, b) => b[1] - a[1]);
  for (const [i] of peaks) {
    if (edges.length >= 2) break;
    if (busy(i)) continue;
    const half = Math.round(30 / stepLen) + 10;
    edges.push({ i0: i - half, i1: i + half, side: curv[i] > 0 ? -1 : 1 }); // lado exterior de la curva
  }
  out.gaps = gaps; out.edges = edges;
  const inR = (i, a, b) => i >= a && i <= b;
  // ¿Hay vacío en este punto? (índice de pista + desplazamiento lateral)
  out.isVoid = (i, lat) => {
    for (const g of gaps) if (inR(i, g.i0, g.i1) && Math.abs(lat) < 60) return true;
    for (const e of edges) if (inR(i, e.i0, e.i1) && lat * e.side > H + 1.8 && lat * e.side < H + 70) return true;
    return false;
  };
  out.isVoidXZ = (x, z) => { const i = out.nearIdxFast(x, z); if (i < 0) return false; return out.isVoid(i, out.lateral(x, z, i)); };
  // sin muro en ese lado (en el abismo no hay muros en ninguno)
  out.noWall = (i, side) => gaps.some(g => inR(i, g.i0 - 1, g.i1 + 1)) || edges.some(e => e.side === side && inR(i, e.i0, e.i1));
  out.safeIdx = i => { for (const g of gaps) if (inR(i, g.i0 - 10, g.i1)) return g.i0 - 30; return i; };
  out.rampAt = (i, lat) => {
    for (const r of ramps) { if (i >= r.i0 && i <= r.i1 && Math.abs(lat) <= r.half) return { ramp: r, t: (i - r.i0) / (r.i1 - r.i0) }; }
    return null;
  };
  // índice libre (lejos de rampas y zona de vuelo) para cajas y placas
  out.freeIdx = (f) => {
    let i = Math.floor(f * SAMPLES);
    for (let k = 0; k < 200; k++, i = (i + 3) % SAMPLES) if (!ramps.some(r => i > r.i0 - 15 && i < r.i1 + (r.type === 'glider' ? 90 : 30)) && !out.gaps.some(g => i > g.i0 - 15 && i < g.i1 + 15) && !out.edges.some(e => i > e.i0 - 10 && i < e.i1 + 10)) return i;
    return Math.floor(f * SAMPLES);
  };

  out.gridPos = slot => {
    const row = Math.floor(slot / 2), side = slot % 2 ? -1 : 1;
    const back = 8 + row * 9 + (slot % 2) * 3.5;
    const idx = (SAMPLES - Math.round(back / stepLen)) % SAMPLES;
    const p = out.point(idx, side * 4.2);
    return { ...p, idx };
  };
  return out;
}
