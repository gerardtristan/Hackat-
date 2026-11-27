// Terreny d'Ales de Cendra: el MATEIX fitxer per al servidor (require) i el navegador (window.TERRAIN)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TERRAIN = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SIZE = 400, RES = 64, STEP = SIZE / (RES - 1);
  const MAX_H = 70, FLAT_H = 6, RIVER_H = 2;
  const DECOR = ['runa', 'torre', 'arbre', 'carcassa', 'fum'];
  // Biomes: w = probabilitat relativa; decor = pesos en l'ordre de DECOR; lo/hi = corba d'altura (més junts = més abrupte);
  // n = mínim d'elements de decor (fins a 60)
  const BIOMES = {
    cendra: { w: 4, decor: [1, 1, 1, 1, 1], lo: 0.25, hi: 0.85, n: 25 },
    desert: { w: 1.5, decor: [2, 1, 0.3, 4, 1], lo: 0.3, hi: 1.0, n: 25 },
    neu: { w: 1.5, decor: [1, 3, 4, 1, 0.5], lo: 0.25, hi: 0.85, n: 30 },
    volca: { w: 1.5, decor: [3, 0.5, 0.2, 1, 4], lo: 0.35, hi: 0.7, n: 30 },
    ruines: { w: 1.5, decor: [5, 2, 0.5, 1, 1], lo: 0.25, hi: 0.85, n: 45 },
  };

  // PRNG determinista: mateixa llavor = mateix món
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const smooth = (e0, e1, v) => { const k = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return k * k * (3 - 2 * k); };
  const lerp = (a, b, k) => a + (b - a) * k;
  // Tria una clau/índex segons pesos amb un valor r entre 0 i 1
  function pick(weights, r) {
    const total = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    for (let i = 0; i < weights.length; i++) if (r * total < (acc += weights[i])) return i;
    return weights.length - 1;
  }

  // Soroll de valor: una graella de cells x cells valors aleatoris, mostrejada amb interpolació suau
  function octave(rnd, cells) {
    const g = new Float32Array((cells + 1) * (cells + 1));
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    return (u, v) => { // u, v entre 0 i 1
      const x = u * cells, y = v * cells;
      const i = Math.min(cells - 1, Math.floor(x)), j = Math.min(cells - 1, Math.floor(y));
      const ax = x - i, ay = y - j, fx = ax * ax * (3 - 2 * ax), fy = ay * ay * (3 - 2 * ay), w = cells + 1;
      return lerp(lerp(g[j * w + i], g[j * w + i + 1], fx), lerp(g[(j + 1) * w + i], g[(j + 1) * w + i + 1], fx), fy);
    };
  }

  function generate(seed) {
    seed = Number(seed) || 0;
    const rnd = mulberry32(seed);
    const names = Object.keys(BIOMES);
    const biome = names[pick(names.map((k) => BIOMES[k].w), rnd())];
    const B = BIOMES[biome];
    const oct = [octave(rnd, 4), octave(rnd, 8), octave(rnd, 16)];
    // Riu: corba sinuosa que travessa el mapa en direcció ra, desplaçada ro del centre
    const ra = rnd() * Math.PI, ro = (rnd() - 0.5) * 120, amp = 10 + rnd() * 15, ph = rnd() * 6.28;
    const ca = Math.cos(ra), sa = Math.sin(ra), K = (2 * Math.PI) / 260;
    const riverD = (x, z) => { // distància (amb signe) al centre del riu, i coordenada al llarg
      const dx = x - 200, dz = z - 200, s = dx * ca + dz * sa;
      return (-dx * sa + dz * ca) - ro - amp * Math.sin(s * K + ph);
    };

    const h = new Float32Array(RES * RES);
    for (let j = 0; j < RES; j++) {
      for (let i = 0; i < RES; i++) {
        const x = i * STEP, z = j * STEP;
        const u = i / (RES - 1), v = j / (RES - 1);
        const n = (oct[0](u, v) + 0.5 * oct[1](u, v) + 0.25 * oct[2](u, v)) / 1.75;
        let y = smooth(B.lo, B.hi, n) * MAX_H;
        y = lerp(FLAT_H, y, smooth(50, 130, Math.sqrt((x - 200) ** 2 + (z - 200) ** 2))); // centre aplanat
        y = lerp(RIVER_H, y, smooth(10, 26, Math.abs(riverD(x, z)))); // llit del riu
        h[j * RES + i] = y;
      }
    }

    // Ponts: perpendiculars al riu en 2-3 punts repartits al llarg del curs
    const bridges = [];
    const nb = 2 + Math.floor(rnd() * 2);
    for (let k = 0; k < nb; k++) {
      const s = (k - (nb - 1) / 2) * (nb === 2 ? 140 : 110);
      const off = ro + amp * Math.sin(s * K + ph);
      const x = 200 + s * ca - off * sa, z = 200 + s * sa + off * ca;
      const slope = amp * K * Math.cos(s * K + ph); // pendent del riu en aquest punt
      const along = ra + Math.atan(slope); // direcció del riu
      bridges.push({ x: r1(x), z: r1(z), angle: r2(along + Math.PI / 2), len: 44, width: 8, y: r1(15 + rnd() * 5) });
    }

    // Decorat segons el bioma: fora del riu i sense tapar ponts; fum a qualsevol lloc
    const t = { seed, biome, size: SIZE, res: RES, h, bridges, decor: [] };
    const n = B.n + Math.floor(rnd() * (61 - B.n));
    for (let tries = 0; t.decor.length < n && tries < 500; tries++) {
      const type = DECOR[pick(B.decor, rnd())];
      const x = 15 + rnd() * 370, z = 15 + rnd() * 370, rot = rnd() * 6.28, sc = 0.6 + rnd() * 0.8;
      if (type !== 'fum' && Math.abs(riverD(x, z)) < 22) continue;
      if (bridges.some((b) => Math.hypot(b.x - x, b.z - z) < 30)) continue;
      t.decor.push([type, r1(x), r1(z), r2(rot), r2(sc)]);
    }
    return t;
  }
  function r1(v) { return Math.round(v * 10) / 10; }
  function r2(v) { return Math.round(v * 100) / 100; }

  // Altura bilineal; fora del mapa, la de la vora
  function heightAt(t, x, z) {
    const gx = Math.max(0, Math.min(RES - 1, x / STEP)), gz = Math.max(0, Math.min(RES - 1, z / STEP));
    const i = Math.min(RES - 2, Math.floor(gx)), j = Math.min(RES - 2, Math.floor(gz));
    const fx = gx - i, fz = gz - j, h = t.h;
    return lerp(lerp(h[j * RES + i], h[j * RES + i + 1], fx), lerp(h[(j + 1) * RES + i], h[(j + 1) * RES + i + 1], fx), fz);
  }

  // Esfera (x,y,z,r) contra el tauler d'algun pont: caixa orientada de len x 2 x width, centrada a (b.x, b.y, b.z)
  // angle = direcció de la llargada al pla x-z (com el yaw: 0 = +x)
  // Punt (x,z) dins la planta del pont b, ampliada r
  function inPlan(b, x, z, r) {
    const dx = x - b.x, dz = z - b.z, c = Math.cos(b.angle), s = Math.sin(b.angle);
    return Math.abs(dx * c + dz * s) < b.len / 2 + r && Math.abs(-dx * s + dz * c) < b.width / 2 + r;
  }
  function bridgeHit(t, x, y, z, r) {
    return t.bridges.some((b) => inPlan(b, x, z, r) && Math.abs(y - b.y) < 1 + r);
  }
  // Índex del pont sota el qual passa el punt (dins la planta i per sota del tauler), o -1
  function underBridge(t, x, y, z) {
    return t.bridges.findIndex((b) => inPlan(b, x, z, 0) && y < b.y - 1);
  }

  return { generate, heightAt, bridgeHit, underBridge, BIOMES: Object.keys(BIOMES), SIZE, RES };
});
