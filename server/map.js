// Mapa fix de Tankada: 24x14 rajoles de 40 px, simètric respecte del centre
const W = 24, H = 14, TILE = 40;

// "1" = paret, "0" = terra. 4 búnquers a les cantonades, 2 barreres dalt/baix i un mur central
const walls = [
  '111111111111111111111111',
  '100000000000000000000001',
  '100000000000000000000001',
  '100011000001100000110001',
  '100011000000000000110001',
  '100000000000000000000001',
  '100000000011110000000001',
  '100000000011110000000001',
  '100000000000000000000001',
  '100011000000000000110001',
  '100011000001100000110001',
  '100000000000000000000001',
  '100000000000000000000001',
  '111111111111111111111111',
];

// Spawns al centre de rajola, en parelles oposades, mirant cap al centre del mapa
const spawns = [[2, 2], [21, 11], [21, 2], [2, 11], [7, 6], [16, 7], [12, 1], [11, 12]].map(([c, r]) => {
  const x = c * TILE + TILE / 2, y = r * TILE + TILE / 2;
  const angle = Math.round(Math.atan2((H * TILE) / 2 - y, (W * TILE) / 2 - x) * 100) / 100;
  return { x, y, angle };
});

module.exports = { W, H, TILE, walls, spawns };

// Auto-check: node server/map.js
if (require.main === module) {
  const assert = require('assert');
  assert.strictEqual(walls.length, H);
  walls.forEach((row, r) => {
    assert.match(row, new RegExp(`^[01]{${W}}$`), `fila ${r}`);
    assert.ok(row[0] === '1' && row[W - 1] === '1', `vora lateral fila ${r}`);
    // Simetria central (punt)
    assert.strictEqual(row, [...walls[H - 1 - r]].reverse().join(''), `simetria fila ${r}`);
  });
  assert.ok(/^1+$/.test(walls[0]) && /^1+$/.test(walls[H - 1]), 'vora dalt/baix');
  assert.strictEqual(spawns.length, 8);
  for (const s of spawns) assert.strictEqual(walls[Math.floor(s.y / TILE)][Math.floor(s.x / TILE)], '0', `spawn en paret ${s.x},${s.y}`);
  console.log('map.js ok');
}
