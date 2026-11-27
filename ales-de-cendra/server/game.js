// Bucle de joc: vol, bales, col·lisions i rondes. Temps simulat (step amb dt) perquè els tests puguin avançar-lo a mà.
// io és el namespace "/ales": només fem servir io.to(code).emit(...). Les regles de cada mode són a modes.js
const TERRAIN = require('../public/shared/terrain');
const MODES = require('./modes');

const DEG = Math.PI / 180;
const SPEED = 40;              // u/s
const YAW_RATE = 90 * DEG;     // rad/s
const PITCH_RATE = 60 * DEG;   // rad/s
const PITCH_MAX = 45 * DEG;
const ROLL_MAX = 40 * DEG;     // només visual
const CEILING = 120;
const EDGE = 20;               // marge on l'avió gira sol cap al centre
const GROUND = 1.5;            // distància mínima al terra
const R = 3;                   // radi de l'avió (i de la bala contra l'avió)
const BULLET_SPEED = 160;
const BULLET_LIFE = 1.5;
const FIRE_EVERY = 0.2;        // 5 trets/s
const MUZZLE = 4;
const PHASE = 3;               // s de countdown i de round_end
const INVULN = 3;              // s d'invulnerabilitat des de l'inici de playing (i en reaparèixer)
const C = 200, SPAWN_R = 120, SPAWN_Y = 60;
const BURN = 5;                // s cremant abans de caure
const EXT_TIME = 2.5;          // s apagant
const EXT_SPEED = 0.4;         // velocitat mentre apaga
const EXT_START = 2;           // càrregues per ronda
const RING_R = 6;
const RING_TYPES = ['escut', 'turbo', 'triple', 'extintor'];
const TURBO = 3, TURBO_X = 1.6, TRIPLE = 8, TRIPLE_ANG = 8 * DEG;
const STORM_AT = 60, STORM_TIME = 45, STORM_FROM = 290, STORM_TO = 60;
// Bits de flags del state
const F_BURN = 1, F_SHIELD = 2, F_TURBO = 4, F_TRIPLE = 8, F_EXT = 16, F_INVULN = 32;

const emit = (io, room, ev, data) => io.to(room.code).emit(ev, data);
const event = (io, room, data) => emit(io, room, 'event', data);
// require dins la funció: rooms.js ja requereix game.js
const emitLobby = (io, room) => require('./rooms').emitLobby(io, room);
const scores = (room) => Object.fromEntries(room.players.map((p) => [p.id, p.score]));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // angle a (-PI, PI]
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const dir = (p) => [Math.cos(p.pitch) * Math.cos(p.yaw), Math.sin(p.pitch), Math.cos(p.pitch) * Math.sin(p.yaw)];

function start(io, room) {
  stop(room);
  room.game = { t: 0, timer: 0, playT: 0, interval: null, planes: [], bullets: [], k: [], scChanged: false, round: 0, map: null, terrain: null };
  if (!newRound(io, room)) return; // newRound emet el map
  // setTimeout amb horari fix: a Windows setInterval(33 ms) només dona 21-24 ticks/s
  const g = room.game, TICK = 1000 / 30;
  let last = Date.now(), next = last + TICK;
  g.running = true;
  const loop = () => {
    if (room.game !== g || !g.running) return; // aturat o partida nova
    // dt real (màx. 0,1 s perquè res travessi res)
    const now = Date.now(), dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    try {
      step(io, room, dt);
      emit(io, room, 'state', snapshot(room));
      g.k = [];
      g.scChanged = false;
    } catch (e) { console.error(`[${room.code}] error al tick:`, e); } // una excepció aquí tombaria tot el servidor
    if (!g.running) return; // toLobby dins de step
    next += TICK;
    if (Date.now() - next > 200) next = Date.now(); // massa retard acumulat: no recuperar a ràfegues
    g.interval = setTimeout(loop, Math.max(0, next - Date.now()));
  };
  g.interval = setTimeout(loop, TICK);
}

function stop(room) {
  if (!room.game) return;
  clearTimeout(room.game.interval);
  room.game.interval = null;
  room.game.running = false;
}

// Torna a la sala d'espera: els clients només canvien de vista amb un state en "lobby"
function toLobby(io, room) {
  stop(room);
  room.state = 'lobby';
  emitLobby(io, room);
  emit(io, room, 'state', snapshot(room));
}

// Avió nou al cercle de sortida (angle a), mirant en tangent (tots giren en el mateix sentit)
function makePlane(g, id, a) {
  const x = C + SPAWN_R * Math.cos(a), z = C + SPAWN_R * Math.sin(a);
  const y = Math.max(SPAWN_Y, TERRAIN.heightAt(g.terrain, x, z) + 20);
  // burning = s de foc que queden; extT = s d'apagar; inv = s d'invulnerabilitat pròpia (reaparició); bridges = ponts ja aprofitats
  return { id, x, y, z, yaw: wrap(a + Math.PI / 2), pitch: 0, roll: 0, alive: true, cool: 0, inv: 0, respawn: 0,
    burning: 0, burnBy: null, burnCause: 'foc', ext: EXT_START, extT: 0, shield: false, turbo: 0, triple: 0, bridges: new Set() };
}

function newRound(io, room) {
  const ready = room.players.filter((p) => p.connected);
  if (ready.length < 2) {
    toLobby(io, room);
    return false;
  }
  ready.forEach((p) => { p.waiting = false; p.extPressed = false; });
  const g = room.game;
  g.mode = MODES.get(room);
  g.round++;
  g.terrain = TERRAIN.generate(Date.now() + g.round);
  const { seed, biome, size, res, bridges } = g.terrain;
  g.map = { seed, biome, size, res, bridges, rings: [] };
  g.planes = ready.map((p, i) => makePlane(g, p.id, (2 * Math.PI * i) / ready.length));
  g.bullets = [];
  g.rings = [];
  g.ringT = g.mode.ringEvery; // s fins al proper anell
  g.ringN = g.ringN || 0;
  g.zone = null;
  g.king = g.mode.rounds ? null : MODES.newKing();
  g.playT = 0;
  room.state = 'countdown';
  g.timer = PHASE;
  emit(io, room, 'map', g.map);
  return true;
}

// Avió fora de combat; si el mode té reaparició, compta enrere
function down(room, plane) {
  plane.alive = false;
  plane.respawn = room.game.mode.respawn;
}

// Avió destruït sense ningú a qui atribuir-ho
function crash(io, room, plane, cause) {
  down(room, plane);
  room.game.k.push([null, plane.id]);
  event(io, room, { t: 'crash', victim: plane.id, cause });
}

// Tombat per un jugador
function kill(io, room, plane, by) {
  down(room, plane);
  room.game.k.push([by, plane.id]);
  event(io, room, { t: 'kill', victim: plane.id, by });
}

// Encén l'avió si no cremava (by null = tempesta)
function ignite(io, room, plane, by, cause = 'foc') {
  if (plane.burning > 0) return;
  Object.assign(plane, { burning: BURN, burnBy: by, burnCause: cause });
  event(io, room, { t: 'burn', victim: plane.id, by });
}

// Impacte de bala: l'escut l'absorbeix; si no, el primer encén i el segon (mentre crema) tomba. Caos: tomba de cop
function damage(io, room, plane, by) {
  if (plane.shield) {
    plane.shield = false;
    return event(io, room, { t: 'hit', victim: plane.id, by, shield: true });
  }
  event(io, room, { t: 'hit', victim: plane.id, by, shield: false });
  if (room.game.mode.oneHit || plane.burning > 0) kill(io, room, plane, by);
  else ignite(io, room, plane, by);
}

// Power-up d'un anell o d'un pont
function powerUp(plane, type) {
  if (type === 'escut') plane.shield = true;
  else if (type === 'turbo') plane.turbo = TURBO;
  else if (type === 'triple') plane.triple = TRIPLE;
  else if (type === 'extintor') plane.ext++;
}

function spawnRing(g) {
  const x = 40 + Math.random() * 320, z = 40 + Math.random() * 320;
  const low = TERRAIN.heightAt(g.terrain, x, z) + 15; // màx. 85: sempre per sota de 100
  g.rings.push({ id: ++g.ringN, x, y: low + Math.random() * (100 - low), z, type: RING_TYPES[Math.floor(Math.random() * 4)] });
}

function playerLeft(io, room, player) {
  // A round_end i game_over no: el rètol ja és a la pantalla
  if (room.state !== 'countdown' && room.state !== 'playing') return;
  const plane = room.game?.planes.find((p) => p.id === player.id);
  if (!plane?.alive) return;
  crash(io, room, plane, 'desconnexio');
  checkRoundEnd(io, room);
}

function checkRoundEnd(io, room) {
  if (room.state !== 'playing') return;
  const res = MODES.roundResult(room, room.game.planes);
  if (!res) return;
  for (const p of room.players) if (res.scorers.includes(p.id)) { p.score++; room.game.scChanged = true; }
  const end = { winner: res.winner, scores: scores(room) };
  if ('team' in res) end.team = res.team;
  emit(io, room, 'round:end', end);
  emitLobby(io, room);
  room.state = 'round_end';
  room.game.timer = PHASE;
}

// Fi de partida: primer jugador amb winScore punts (en equips, també l'equip)
function checkGameOver(io, room) {
  const champ = room.players.find((p) => p.score >= room.game.mode.winScore);
  if (!champ) return false;
  room.state = 'game_over';
  const end = { winner: champ.id, scores: scores(room) };
  if (room.game.mode.teams) end.team = MODES.team(room, champ.id);
  emit(io, room, 'game:end', end);
  emitLobby(io, room);
  return true;
}

// Distància² del punt c al segment a-b (bales ràpides: no travessen l'avió entre dos ticks)
function segDist2(a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const len2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const k = len2 ? Math.max(0, Math.min(1, (ac[0] * ab[0] + ac[1] * ab[1] + ac[2] * ab[2]) / len2)) : 0;
  return (ac[0] - k * ab[0]) ** 2 + (ac[1] - k * ab[1]) ** 2 + (ac[2] - k * ab[2]) ** 2;
}

function step(io, room, dt) {
  const g = room.game;
  if (!g) return;
  g.t += dt;

  if (room.state === 'countdown' || room.state === 'round_end') {
    g.timer -= dt;
    if (g.timer > 1e-9) return;
    if (room.state === 'countdown') { room.state = 'playing'; return; }
    if (!checkGameOver(io, room)) newRound(io, room);
    return;
  }
  if (room.state !== 'playing') return;
  g.playT += dt;
  const T = g.terrain, M = g.mode;
  const players = new Map(room.players.map((p) => [p.id, p]));

  // Reaparició (rei): als 3 s de caure, si el jugador és connectat; qui entra a mitja partida també hi surt
  if (M.respawn) {
    for (const pl of room.players) if (pl.connected && !g.planes.some((p) => p.id === pl.id)) g.planes.push({ id: pl.id, alive: false, respawn: 0 });
    g.planes.forEach((p, i) => {
      if (p.alive || (p.respawn -= dt) > 0 || !players.get(p.id)?.connected) return;
      g.planes[i] = Object.assign(makePlane(g, p.id, Math.random() * 2 * Math.PI), { inv: INVULN });
      players.get(p.id).waiting = false;
    });
  }

  // Tempesta: als 60 s es tanca de 290 a 60 en 45 s
  if (M.storm && g.playT >= STORM_AT) g.zone = [C, C, STORM_FROM - (STORM_FROM - STORM_TO) * Math.min(1, (g.playT - STORM_AT) / STORM_TIME)];
  // Anells: un cada ringEvery s, màxim ringMax vius
  g.ringT -= dt;
  if (g.ringT <= 0) {
    g.ringT += M.ringEvery;
    if (g.rings.length < M.ringMax) spawnRing(g);
  }

  // Vol arcade
  for (const p of g.planes) {
    if (!p.alive) continue;
    const pl = players.get(p.id) || {};
    const input = pl.input || {};
    // Extintor (flanc guardat per rooms.js): només si crema i no està apagant
    if (pl.extPressed) {
      pl.extPressed = false;
      if (p.burning > 0 && p.extT <= 0 && p.ext > 0) { p.ext--; p.extT = EXT_TIME; }
    }
    let turn = input.yaw || 0;
    // A la vora, gira sol cap al centre
    if (p.x < EDGE || p.x > 400 - EDGE || p.z < EDGE || p.z > 400 - EDGE) {
      const diff = wrap(Math.atan2(C - p.z, C - p.x) - p.yaw);
      turn = Math.abs(diff) < YAW_RATE * dt ? diff / (YAW_RATE * dt) : Math.sign(diff);
    }
    p.yaw = wrap(p.yaw + turn * YAW_RATE * dt);
    p.roll = turn * ROLL_MAX;
    // pitch tendeix a l'objectiu (0 sense entrada = auto-anivellat)
    const target = (input.pitch || 0) * PITCH_MAX;
    p.pitch += Math.max(-PITCH_RATE * dt, Math.min(PITCH_RATE * dt, target - p.pitch));
    const [dx, dy, dz] = dir(p);
    const v = SPEED * (p.turbo > 0 ? TURBO_X : 1) * (p.extT > 0 ? EXT_SPEED : 1) * dt;
    p.x = Math.max(0, Math.min(400, p.x + dx * v));
    p.y = Math.min(CEILING, p.y + dy * v);
    p.z = Math.max(0, Math.min(400, p.z + dz * v));

    // Trets: mantenir fire = ràfega (apagant no es dispara); triple = vano de ±8°
    p.cool -= dt;
    if (input.fire && p.cool <= 0 && p.extT <= 0) {
      p.cool = FIRE_EVERY;
      for (const off of p.triple > 0 ? [-TRIPLE_ANG, 0, TRIPLE_ANG] : [0]) {
        const [bx, by, bz] = off ? dir({ yaw: p.yaw + off, pitch: p.pitch }) : [dx, dy, dz];
        g.bullets.push({ x: p.x + bx * MUZZLE, y: p.y + by * MUZZLE, z: p.z + bz * MUZZLE, vx: bx * BULLET_SPEED, vy: by * BULLET_SPEED, vz: bz * BULLET_SPEED, owner: p.id, age: 0 });
      }
    }
    p.turbo = Math.max(0, p.turbo - dt);
    p.triple = Math.max(0, p.triple - dt);
    p.inv = Math.max(0, p.inv - dt);
  }

  // Xocs amb el terreny i els ponts; passar per sota d'un pont = power-up (un cop per pont i ronda)
  for (const p of g.planes) {
    if (!p.alive) continue;
    if (p.y < TERRAIN.heightAt(T, p.x, p.z) + GROUND) { crash(io, room, p, 'terra'); continue; }
    if (TERRAIN.bridgeHit(T, p.x, p.y, p.z, R)) { crash(io, room, p, 'pont'); continue; }
    const bi = TERRAIN.underBridge(T, p.x, p.y, p.z);
    if (bi >= 0 && !p.bridges.has(bi)) {
      p.bridges.add(bi);
      const type = RING_TYPES[Math.floor(Math.random() * 4)];
      powerUp(p, type);
      event(io, room, { t: 'bridge', id: p.id, type });
    }
  }
  // Avió contra avió: cauen tots dos
  const alive = g.planes.filter((p) => p.alive);
  const hitPlanes = new Set();
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = alive[i], b = alive[j];
      if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 < (2 * R) ** 2) hitPlanes.add(a).add(b);
    }
  }
  hitPlanes.forEach((p) => crash(io, room, p, 'avio'));

  for (const p of g.planes) {
    if (!p.alive) continue;
    // Anells: travessar-lo = power-up
    const ring = g.rings.find((r) => (r.x - p.x) ** 2 + (r.y - p.y) ** 2 + (r.z - p.z) ** 2 < RING_R ** 2);
    if (ring) {
      g.rings = g.rings.filter((r) => r !== ring);
      powerUp(p, ring.type);
      event(io, room, { t: 'pickup', id: p.id, type: ring.type });
    }
    // Fora de la tempesta (distància horitzontal), s'encén
    if (g.zone && (p.x - C) ** 2 + (p.z - C) ** 2 > g.zone[2] ** 2) ignite(io, room, p, null, 'tempesta');
  }

  // Bales: moure, caducar, xocar amb terra/ponts i amb avions (segment del tick contra esfera); companys d'equip no
  for (const b of g.bullets) {
    const from = [b.x, b.y, b.z];
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    b.age += dt;
    if (b.age > BULLET_LIFE || b.y < TERRAIN.heightAt(T, b.x, b.z) || TERRAIN.bridgeHit(T, b.x, b.y, b.z, 0)) { b.dead = true; continue; }
    for (const p of g.planes) {
      if (!p.alive || p.id === b.owner || g.playT < INVULN || p.inv > 0 || MODES.friendly(room, b.owner, p.id)) continue;
      if (segDist2(from, [b.x, b.y, b.z], [p.x, p.y, p.z]) < R * R) {
        b.dead = true;
        damage(io, room, p, b.owner);
        break;
      }
    }
  }
  g.bullets = g.bullets.filter((b) => !b.dead);

  // Foc i extintor: mentre s'apaga, el foc no avança
  for (const p of g.planes) {
    if (!p.alive || p.burning <= 0) continue;
    if (p.extT > 0) {
      p.extT -= dt;
      if (p.extT <= 0) {
        Object.assign(p, { extT: 0, burning: 0, burnBy: null });
        event(io, room, { t: 'extinguished', id: p.id });
      }
      continue;
    }
    p.burning -= dt;
    if (p.burning > 0) continue;
    if (p.burnBy) kill(io, room, p, p.burnBy);
    else crash(io, room, p, p.burnCause);
  }

  // Rei: punts per estar sol a la zona; sense rondes, la partida s'acaba en arribar a winScore
  if (g.king) {
    if (MODES.kingTick(room, g, dt)) g.scChanged = true;
    checkGameOver(io, room);
  }
  checkRoundEnd(io, room);
}

function snapshot(room) {
  const g = room.game || { t: 0, planes: [], bullets: [], k: [] };
  const inv0 = room.state === 'countdown' || (room.state === 'playing' && g.playT < INVULN);
  const s = {
    t: r2(g.t),
    s: room.state,
    // Al rei, un avió esperant la reaparició pot no tenir posició encara: no s'envia
    p: g.planes.filter((p) => p.x !== undefined).map((p) => [p.id, r1(p.x), r1(p.y), r1(p.z), r2(p.yaw), r2(p.pitch), r2(p.roll), p.alive ? 1 : 0,
      p.alive ? (p.burning > 0 ? F_BURN : 0) | (p.shield ? F_SHIELD : 0) | (p.turbo > 0 ? F_TURBO : 0) |
        (p.triple > 0 ? F_TRIPLE : 0) | (p.extT > 0 ? F_EXT : 0) | (inv0 || p.inv > 0 ? F_INVULN : 0) : 0, p.ext]),
    b: g.bullets.map((b) => [r1(b.x), r1(b.y), r1(b.z)]),
    r: (g.rings || []).map((r) => [r.id, r1(r.x), r1(r.y), r1(r.z), r.type]),
    z: g.zone ? [C, C, r1(g.zone[2])] : null,
    k: g.k,
  };
  if (g.king) s.h = MODES.kingState(g.king); // zona del rei: només en mode rei
  if (g.scChanged) s.sc = scores(room);
  return s;
}

module.exports = { start, stop, toLobby, playerLeft, step, snapshot };
