// Generador de mapes de Tankada: 24x14 rajoles de 40 px, aleatori per llavor (mulberry32), simetria puntual i biomes
const W = 24, H = 14, TILE = 40;
const R = 14;            // radi del tanc
const MIN_SPAWN = 160;   // px entre sortides
const BIOMES = ['bosc', 'desert', 'neu', 'ruines', 'volca'];
const DECOR = {
  bosc: ['matoll', 'herba', 'bolet', 'tronc'],
  desert: ['roca', 'cactus', 'crater', 'petjades'],
  neu: ['roca', 'bassal', 'petjades'],
  ruines: ['runa', 'crater', 'bassal', 'ferralla'],
  volca: ['roca', 'crater', 'esquerda'],
};

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Formes base com a llistes de [fila, col]; després es giren/inverteixen a l'atzar
function randomShape(rnd) {
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const cells = [];
  const k = int(0, 4);
  if (k === 0) { const n = int(4, 7); for (let i = 0; i < n; i++) cells.push([0, i]); }                   // barra
  else if (k === 1) { const n = int(2, 4); for (let i = 0; i < n; i++) cells.push([0, i], [1, i]); }       // bloc/quadrat
  else if (k === 2) { const a = int(3, 5), b = int(3, 4);                                                   // L
    for (let i = 0; i < a; i++) cells.push([i, 0]);
    for (let i = 1; i < b; i++) cells.push([a - 1, i]); }
  else if (k === 3) { cells.push([0, 0], [0, 1], [0, 2], [1, 1], [2, 1]); if (rnd() < 0.5) cells.push([3, 1]); }  // T
  else cells.push([0, 1], [1, 0], [1, 1], [1, 2], [2, 1]);                                                  // grup en creu
  const tr = rnd() < 0.5, fr = rnd() < 0.5, fc = rnd() < 0.5;
  const out = cells.map(([r, c]) => (tr ? [c, r] : [r, c])).map(([r, c]) => [fr ? -r : r, fc ? -c : c]);
  const mr = Math.min(...out.map((p) => p[0])), mc = Math.min(...out.map((p) => p[1]));
  return out.map(([r, c]) => [r - mr, c - mc]); // offsets >= 0
}

// Vora tancada, tot el terra connectat, cada terra dins d'un quadrat 2x2 de terra, i 12-22% de paret interior
function validate(walls) {
  const f = new Uint8Array(W * H); // 1 = terra (índex pla r*W+c)
  let total = 0, start = -1, inner = 0;
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const floor = walls[r].charCodeAt(c) === 48, i = r * W + c;
    if (r === 0 || c === 0 || r === H - 1 || c === W - 1) { if (floor) return 'vora'; }
    else if (floor) { f[i] = 1; total++; if (start < 0) start = i; }
    else inner++;
  }
  if (inner < 0.12 * 264 || inner > 0.22 * 264) return 'percentatge';
  // Amb la vora tancada, els veïns d'un terra sempre són dins del mapa
  for (let i = 0; i < W * H; i++) {
    if (f[i] && !((f[i - W - 1] && f[i - W] && f[i - 1]) || (f[i - W] && f[i - W + 1] && f[i + 1]) ||
      (f[i - 1] && f[i + W - 1] && f[i + W]) || (f[i + 1] && f[i + W] && f[i + W + 1]))) return 'passadis';
  }
  const stack = [start];
  let seen = 1;
  f[start] = 2;
  while (stack.length) {
    const i = stack.pop();
    for (const j of [i + 1, i - 1, i + W, i - W]) if (f[j] === 1) { f[j] = 2; seen++; stack.push(j); }
  }
  return seen === total ? null : 'connectat';
}

// Un intent de mapa amb el PRNG donat; null si no passa les validacions
function attempt(rnd) {
  const g = new Uint8Array(W * H);   // 1 = paret interior (la vora va a part)
  const blk = new Uint8Array(W * H); // 1 = a 2 rajoles o menys d'una paret interior (simètric com g)
  let pairs = 0, count = 0;
  for (let tries = 0; tries < 80 && pairs < 5 && !(pairs >= 3 && count >= 32); tries++) {
    const shape = randomShape(rnd);
    let hr = 0, hc = 0;
    for (const [r, c] of shape) { hr = Math.max(hr, r); hc = Math.max(hc, c); }
    const r0 = 1 + Math.floor(rnd() * (H - 2 - hr)), c0 = 1 + Math.floor(rnd() * (W - 2 - hc));
    const cells = shape.map(([r, c]) => [r0 + r, c0 + c]);
    const set = new Set(cells.map(([r, c]) => r * W + c));
    // Enganxada a la vora o a 2+ rajoles (mai a 1), lluny de les altres formes i de la seva imatge simètrica
    const nearMirror = 2 * r0 + 2 * hr >= H - 3 && 2 * r0 <= H + 1 && 2 * c0 + 2 * hc >= W - 3 && 2 * c0 <= W + 1;
    const bad = cells.some(([r, c]) => blk[r * W + c] ||
      (r === 2 && !set.has(W + c)) || (r === H - 3 && !set.has((H - 2) * W + c)) || (c === 2 && !set.has(r * W + 1)) || (c === W - 3 && !set.has(r * W + W - 2)) ||
      (nearMirror && cells.some(([r2, c2]) => Math.abs(H - 1 - r2 - r) <= 2 && Math.abs(W - 1 - c2 - c) <= 2)));
    if (bad) continue;
    for (const [r, c] of cells) for (const [a, b] of [[r, c], [H - 1 - r, W - 1 - c]]) {
      g[a * W + b] = 1;
      for (let i = Math.max(0, a - 2); i <= Math.min(H - 1, a + 2); i++) for (let j = Math.max(0, b - 2); j <= Math.min(W - 1, b + 2); j++) blk[i * W + j] = 1;
    }
    pairs++;
    count += 2 * cells.length;
  }
  if (pairs < 3) return null;
  const walls = [];
  for (let r = 0; r < H; r++) {
    let row = '';
    for (let c = 0; c < W; c++) row += r === 0 || c === 0 || r === H - 1 || c === W - 1 || g[r * W + c] ? '1' : '0';
    walls.push(row);
  }
  if (validate(walls)) return null;

  // Sortides: mostreig de punt més llunyà sobre els centres de rajola de terra (un cercle de radi 14 hi cap sempre)
  const cx = [], cy = [];
  walls.forEach((row, r) => { for (let c = 0; c < W; c++) if (row[c] === '0') { cx.push(c * TILE + TILE / 2); cy.push(r * TILE + TILE / 2); } });
  const n = cx.length, best = new Float64Array(n).fill(Infinity), pts = [];
  let k = Math.floor(rnd() * n);
  for (;;) {
    pts.push({ x: cx[k], y: cy[k] });
    if (pts.length === 8) break;
    const x = cx[k], y = cy[k];
    k = 0;
    for (let i = 0; i < n; i++) {
      best[i] = Math.min(best[i], (cx[i] - x) ** 2 + (cy[i] - y) ** 2);
      if (best[i] > best[k]) k = i;
    }
    if (best[k] < MIN_SPAWN ** 2) return null;
  }
  const spawns = pts.map(({ x, y }) => ({ x, y, angle: Math.round(Math.atan2(H * TILE / 2 - y, W * TILE / 2 - x) * 100) / 100 }));
  return { walls, spawns };
}

function generate(seed) {
  const rnd = mulberry32(seed);
  const biome = BIOMES[Math.floor(rnd() * BIOMES.length)];
  let m;
  while (!(m = attempt(rnd))) generate.regens++; // torna a provar amb el PRNG següent
  // Decoració: sobre terra i a més de 40 px de les sortides
  const types = DECOR[biome], decor = [];
  const n = 25 + Math.floor(rnd() * 26);
  const r2 = (v) => Math.round(v * 100) / 100;
  while (decor.length < n) {
    const x = Math.floor(TILE + rnd() * (W - 2) * TILE), y = Math.floor(TILE + rnd() * (H - 2) * TILE);
    if (m.walls[Math.floor(y / TILE)][Math.floor(x / TILE)] !== '0') continue;
    if (m.spawns.some((s) => (s.x - x) ** 2 + (s.y - y) ** 2 <= 40 * 40)) continue;
    decor.push([types[Math.floor(rnd() * types.length)], x, y, r2(rnd() * 2 * Math.PI), r2(0.6 + rnd() * 0.8)]);
  }
  return { w: W, h: H, tile: TILE, walls: m.walls, biome, seed, decor, spawns: m.spawns };
}
generate.regens = 0; // comptador d'intents fallits (per a l'auto-check)

// Missatge "map": el mapa sense les sortides
const toMessage = ({ spawns, ...msg }) => msg;

module.exports = { W, H, TILE, BIOMES, generate, toMessage, validate };

// Auto-check: node server/map.js
if (require.main === module) {
  const assert = require('assert');
  const t0 = Date.now();
  const maps = [];
  for (let s = 1; s <= 500; s++) maps.push(generate(s));
  const ms = Date.now() - t0;
  assert.ok(ms < 1000, `massa lent: ${ms} ms`);
  assert.deepStrictEqual(generate(42), generate(42), 'determinista');
  const biomes = new Set();
  for (const m of maps) {
    const { walls, spawns, decor } = m, id = `llavor ${m.seed}`;
    biomes.add(m.biome);
    assert.ok(BIOMES.includes(m.biome), id);
    assert.ok(m.w === W && m.h === H && m.tile === TILE && walls.length === H, id);
    walls.forEach((row, r) => {
      assert.match(row, /^[01]{24}$/, id);
      assert.ok(row[0] === '1' && row[W - 1] === '1', `vora ${id}`);
      for (let c = 0; c < W; c++) assert.strictEqual(row[c], walls[H - 1 - r][W - 1 - c], `simetria ${id}`);
    });
    assert.ok(/^1+$/.test(walls[0]) && /^1+$/.test(walls[H - 1]), `vora ${id}`);
    assert.strictEqual(validate(walls), null, id);
    // Blocs interiors (components connexos de paret sense la vora): 6-10
    const seen = new Set();
    let blocks = 0;
    for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) {
      if (walls[r][c] !== '1' || seen.has(r * W + c)) continue;
      blocks++;
      const st = [[r, c]];
      seen.add(r * W + c);
      while (st.length) {
        const [a, b] = st.pop();
        for (const [i, j] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) {
          if (i > 0 && j > 0 && i < H - 1 && j < W - 1 && walls[i][j] === '1' && !seen.has(i * W + j)) { seen.add(i * W + j); st.push([i, j]); }
        }
      }
    }
    assert.ok(blocks >= 6 && blocks <= 10, `${blocks} blocs ${id}`);
    // Sortides: 8, cercle lliure de paret, >= 160 px, mirant al centre
    assert.strictEqual(spawns.length, 8, id);
    spawns.forEach((s, i) => {
      for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
        if (walls[r][c] !== '1') continue;
        const dx = s.x - Math.max(c * TILE, Math.min(s.x, c * TILE + TILE)), dy = s.y - Math.max(r * TILE, Math.min(s.y, r * TILE + TILE));
        assert.ok(dx * dx + dy * dy >= R * R, `sortida en paret ${id}`);
      }
      spawns.slice(i + 1).forEach((o) => assert.ok(Math.hypot(s.x - o.x, s.y - o.y) >= MIN_SPAWN, `sortides properes ${id}`));
      assert.ok(Math.abs(s.angle - Math.atan2(280 - s.y, 480 - s.x)) < 0.01, `angle ${id}`);
    });
    // Decoració
    assert.ok(decor.length >= 25 && decor.length <= 50, id);
    for (const [type, x, y, rot, sc] of decor) {
      assert.ok(DECOR[m.biome].includes(type), id);
      assert.ok(Number.isInteger(x) && Number.isInteger(y) && walls[Math.floor(y / TILE)][Math.floor(x / TILE)] === '0', `decor en paret ${id}`);
      assert.ok(spawns.every((s) => Math.hypot(s.x - x, s.y - y) > 40), `decor sobre sortida ${id}`);
      assert.ok(rot === Math.round(rot * 100) / 100 && sc === Math.round(sc * 100) / 100 && sc >= 0.6 && sc <= 1.4, id);
    }
    assert.ok(!('spawns' in toMessage(m)) && toMessage(m).walls === walls, id);
  }
  assert.strictEqual(biomes.size, BIOMES.length, 'surten tots els biomes');
  const pct = ((100 * generate.regens) / (500 + generate.regens)).toFixed(1);
  console.log(`map.js ok: 500 llavors en ${ms} ms, ${generate.regens} intents refets (${pct}% dels intents)`);
}
