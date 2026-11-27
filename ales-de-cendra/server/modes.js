// Modes de joc: cada mode decideix quan s'acaba la ronda, qui guanya, el mal entre avions i la reaparició.
// game.js en llegeix les opcions amb get(room) (room.mode el posa rooms.js)
const DEF = { storm: true, rounds: true, teams: false, oneHit: false, respawn: 0, winScore: 5, ringEvery: 12, ringMax: 3 };
const MODES = {
  classica: { ...DEF },
  equips: { ...DEF, teams: true },
  rei: { ...DEF, rounds: false, respawn: 3, winScore: 30, storm: false }, // sense rondes ni tempesta: reaparició als 3 s
  caos: { ...DEF, oneHit: true, ringEvery: 4, ringMax: 6 },
};
const get = (room) => MODES[room.mode] || MODES.classica;

// Equips per ordre d'entrada: parells A, senars B
const team = (room, id) => (room.players.findIndex((p) => p.id === id) % 2 ? 'B' : 'A');
// Companys d'equip: les bales no es fan mal
const friendly = (room, a, b) => get(room).teams && a !== b && team(room, a) === team(room, b);

// Fi de ronda: null si continua; si no {winner, scorers:[ids que sumen 1], team?}
function roundResult(room, planes) {
  const m = get(room);
  if (!m.rounds) return null;
  const alive = planes.filter((p) => p.alive);
  // Equips només si la ronda ha començat amb tots dos equips; si no, com la clàssica
  if (m.teams && new Set(planes.map((p) => team(room, p.id))).size > 1) {
    const left = new Set(alive.map((p) => team(room, p.id)));
    if (left.size > 1) return null;
    if (!left.size) return { winner: null, scorers: [], team: null };
    const t = [...left][0];
    return { winner: alive[0].id, team: t, scorers: planes.filter((p) => team(room, p.id) === t).map((p) => p.id) };
  }
  if (alive.length > 1) return null;
  return { winner: alive[0]?.id ?? null, scorers: alive.map((p) => p.id) };
}

// --- Rei del cel: zona cilíndrica aèria que canvia de lloc cada 20 s ---
const KING = { r: 30, lo: 40, hi: 90, move: 20, area: 80 }; // area: semiamplada de la zona central on pot sortir
const newKing = (rnd = Math.random) => ({ x: 200 + (rnd() * 2 - 1) * KING.area, z: 200 + (rnd() * 2 - 1) * KING.area, t: KING.move });
const inKing = (k, p) => (p.x - k.x) ** 2 + (p.z - k.z) ** 2 < KING.r ** 2 && p.y >= KING.lo && p.y <= KING.hi;
// Avança la zona; qui hi és SOL acumula temps i suma 1 punt per segon. Retorna true si han canviat els punts
function kingTick(room, g, dt) {
  if ((g.king.t -= dt) <= 0) g.king = newKing();
  const inside = g.planes.filter((p) => p.alive && inKing(g.king, p));
  if (inside.length !== 1) return false;
  const p = inside[0];
  p.kingT = (p.kingT || 0) + dt;
  if (p.kingT < 1 - 1e-9) return false; // marge: 30 x 1/30 no fa exactament 1
  p.kingT -= 1;
  const pl = room.players.find((q) => q.id === p.id);
  if (pl) pl.score++;
  return !!pl;
}
// Camp h del state: [cx, cy, cz, radi] (cy = centre en altura; el cilindre va de y=40 a y=90)
const kingState = (k) => (k ? [Math.round(k.x * 10) / 10, (KING.lo + KING.hi) / 2, Math.round(k.z * 10) / 10, KING.r] : null);

module.exports = { MODES, get, team, friendly, roundResult, KING, newKing, inKing, kingTick, kingState };
