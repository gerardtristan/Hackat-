// Bucle de joc: física, bales, rondes. Tot el temps és simulat (step amb dt) perquè els tests puguin avançar-lo a mà
const MAP = require('./map');
const MODES = require('./modes');

const R = 14;            // radi del tanc
const TURN = 3;          // rad/s
const SPEED = 110;       // px/s
const BULLET_R = 4;
const BULLET_LIFE = 4;   // s
const SELF_SAFE = 0.15;  // s que la bala pròpia ignora el seu tanc
const PHASE = 3;         // s de countdown i de round_end
// Mecàniques
const BURN = 5, BURN_SLOW = 0.8;          // s de foc i velocitat mentre crema
const REPAIR = 2.5, EXT_START = 2, EXT_MAX = 3;
const SHIELD = 8, TURBO = 5, TURBO_BOOST = 1.5, REBOT_SHOTS = 3, REBOT_BOUNCES = 3, SPREAD = Math.PI / 12; // ±15°
const PU_EVERY = 8, PU_MAX = 3, PU_FAR = 80, PU_PICK = 26;
const PU_TYPES = ['escut', 'turbo', 'rebot', 'triple', 'extintor'];
const STORM_AT = 60, STORM_CLOSE = 30, STORM_R = 60;
const ZONE_R = 70, ZONE_MOVE = 25, ZONE_TICK = 2;
const EPS = 1e-9;        // la suma de dt de 1/30 no arriba mai exacta

const emit = (io, room, ev, data) => io.to(room.code).emit(ev, data);
const event = (io, room, data) => emit(io, room, 'event', data);
// require dins la funció: rooms.js ja requereix game.js
const emitLobby = (io, room) => require('./rooms').emitLobby(io, room);
const T = MAP.TILE;
// Mode invàlid o sense definir = classica
const cfgOf = (room) => MODES[Object.hasOwn(MODES, room.mode ?? '') ? room.mode : 'classica'];

// Les col·lisions llegeixen sempre les parets del mapa de la ronda (room.game.map.walls)
function isWall(walls, col, row) {
  return walls[row]?.[col] !== '0'; // fora del mapa compta com a paret
}
function pointInWall(walls, x, y) {
  return isWall(walls, Math.floor(x / T), Math.floor(y / T));
}
// Cercle (x,y,r) que toca alguna rajola de paret
function circleHitsWall(walls, x, y, r) {
  for (let row = Math.floor((y - r) / T); row <= Math.floor((y + r) / T); row++) {
    for (let col = Math.floor((x - r) / T); col <= Math.floor((x + r) / T); col++) {
      if (!isWall(walls, col, row)) continue;
      const dx = x - Math.max(col * T, Math.min(x, col * T + T));
      const dy = y - Math.max(row * T, Math.min(y, row * T + T));
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const blocked = (room, tank, x, y) =>
  circleHitsWall(room.game.map.walls, x, y, R) ||
  room.game.tanks.some((o) => o !== tank && o.alive && dist2(o, { x, y }) < (2 * R) ** 2);
// Centre d'una rajola de terra a l'atzar que compleixi ok (null si no en troba)
function randomFloor(map, ok = () => true) {
  for (let i = 0; i < 300; i++) {
    const c = 1 + Math.floor(Math.random() * (MAP.W - 2)), r = 1 + Math.floor(Math.random() * (MAP.H - 2));
    const pt = { x: c * T + T / 2, y: r * T + T / 2 };
    if (map.walls[r][c] === '0' && ok(pt)) return pt;
  }
  return null;
}
// Estat de mecàniques d'un tanc nou (a cada ronda o en reaparèixer)
const fresh = () => ({ alive: true, burn: 0, rep: 0, burnBy: null, shield: 0, turbo: 0, rebot: 0, triple: false, ext: EXT_START, respawn: 0 });
const POWER = {
  escut: (t) => (t.shield = SHIELD),
  turbo: (t) => (t.turbo = TURBO),
  rebot: (t) => (t.rebot = REBOT_SHOTS),
  triple: (t) => (t.triple = true),
  extintor: (t) => (t.ext = Math.min(EXT_MAX, t.ext + 1)),
};

function start(io, room) {
  stop(room);
  room.teamScore ??= { groc: 0, blau: 0 };
  room.game = { t: 0, timer: 0, interval: null, tanks: [], bullets: [], round: 0, map: null };
  if (!newRound(io, room)) return; // newRound emet el map
  let last = Date.now();
  room.game.interval = setInterval(() => {
    // dt real: a Windows setInterval de 33 ms va a ~50 ms i el joc aniria lent (màx. 0,1 s per no travessar parets)
    const now = Date.now(), dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    try {
      step(io, room, dt);
      if (room.game) emit(io, room, 'state', snapshot(room));
    } catch (e) { console.error(`[${room.code}] error al tick:`, e); } // una excepció aquí tombaria tot el servidor
  }, 1000 / 30);
}

function stop(room) {
  if (room.game?.interval) clearInterval(room.game.interval);
  if (room.game) room.game.interval = null;
}

// Torna a la sala d'espera: els clients només canvien de vista amb un state en "lobby"
function toLobby(io, room) {
  stop(room);
  room.state = 'lobby';
  emitLobby(io, room);
  emit(io, room, 'state', snapshot(room));
}

function newRound(io, room) {
  const ready = room.players.filter((p) => p.connected);
  if (ready.length < 2) {
    toLobby(io, room);
    return false;
  }
  const cfg = cfgOf(room);
  // Equips: si un equip s'ha quedat sense ningú connectat, es tornen a repartir
  if (cfg.teams && !['groc', 'blau'].every((tm) => ready.some((p) => p.team === tm))) require('./rooms').balanceTeams(room);
  ready.forEach((p) => (p.waiting = false));
  const g = room.game;
  g.round++;
  g.map = MAP.generate(Date.now() + g.round);
  g.tanks = ready.map((p, i) => ({ id: p.id, team: cfg.teams ? p.team : null, ...g.map.spawns[i % g.map.spawns.length], ...fresh() }));
  g.bullets = [];
  Object.assign(g, { time: 0, powerups: [], puT: 0, storm: null, zone: null, zoneT: 0, holder: null, holdT: 0 });
  if (cfg.zone) g.zone = { ...randomFloor(g.map), r: ZONE_R };
  // Sense rondes (Rei): els punts són els del turó i comencen a zero
  if (!cfg.rounds) {
    g.sc = {};
    ready.forEach((p) => { g.sc[p.id] = 0; p.score = 0; });
    emitLobby(io, room);
  }
  room.state = 'countdown';
  g.timer = PHASE;
  emit(io, room, 'map', MAP.toMessage(g.map));
  return true;
}

function playerLeft(io, room, player) {
  // A round_end i game_over no: un esclat sobre el rètol final quedaria malament
  if (room.state !== 'countdown' && room.state !== 'playing') return;
  const tank = room.game?.tanks.find((t) => t.id === player.id);
  if (!tank?.alive) return;
  Object.assign(tank, { alive: false, burn: 0, rep: 0, respawn: cfgOf(room).respawn });
  event(io, room, { type: 'hit', victim: player.id, by: null });
  checkRoundEnd(io, room);
}

// Mort d'un tanc: hit (compatibilitat) + kill amb la causa
function kill(io, room, tank, by, causa) {
  Object.assign(tank, { alive: false, burn: 0, rep: 0, respawn: cfgOf(room).respawn });
  event(io, room, { type: 'hit', victim: tank.id, by });
  event(io, room, { type: 'kill', victim: tank.id, by, causa });
}
function ignite(io, room, tank, by) {
  tank.burn = BURN;
  tank.burnBy = by;
  event(io, room, { type: 'burn', victim: tank.id, by });
}
// Impacte de bala: escut > encendre > explotar
function hitTank(io, room, tank, by) {
  if (tank.shield > 0) { tank.shield = 0; return; }
  if (!cfgOf(room).fire || tank.burn > 0 || tank.rep > 0) return kill(io, room, tank, by, 'bala');
  ignite(io, room, tank, by);
}

function checkRoundEnd(io, room) {
  const cfg = cfgOf(room);
  if (room.state !== 'playing' || !cfg.rounds) return;
  const alive = room.game.tanks.filter((t) => t.alive);
  if (cfg.teams) {
    if (new Set(alive.map((t) => t.team)).size > 1) return;
    const team = alive[0]?.team ?? null; // null = empat
    if (team) {
      room.teamScore[team]++;
      for (const t of room.game.tanks) if (t.team === team) { const p = room.players.find((q) => q.id === t.id); if (p) p.score++; }
    }
    event(io, room, { type: 'round_end', winner: null, team });
  } else {
    if (alive.length > 1) return;
    const winner = alive[0]?.id ?? null;
    const wp = room.players.find((p) => p.id === winner);
    if (wp) wp.score++;
    event(io, room, { type: 'round_end', winner });
  }
  emitLobby(io, room);
  room.state = 'round_end';
  room.game.timer = PHASE;
}

function step(io, room, dt) {
  const g = room.game;
  if (!g) return;
  const cfg = cfgOf(room);
  g.t += dt;

  // Flancs de foc i extintor: només en false->true (també es llegeixen fora de playing perquè no actuïn en començar)
  const fired = new Set(), exted = new Set();
  for (const p of room.players) {
    const f = !!p.input?.fire, e = !!p.input?.ext;
    if (f && !p.lastFire) fired.add(p.id);
    if (e && !p.lastExt) exted.add(p.id);
    p.lastFire = f;
    p.lastExt = e;
  }

  if (room.state === 'countdown' || room.state === 'round_end') {
    g.timer -= dt;
    if (g.timer > EPS) return;
    if (room.state === 'countdown') { room.state = 'playing'; return; }
    if (cfg.teams) {
      const team = ['groc', 'blau'].find((tm) => room.teamScore[tm] >= cfg.winScore);
      if (team) { room.state = 'game_over'; return event(io, room, { type: 'game_over', winner: null, team }); }
    } else {
      const champ = room.players.find((p) => p.score >= cfg.winScore);
      if (champ) { room.state = 'game_over'; return event(io, room, { type: 'game_over', winner: champ.id }); }
    }
    newRound(io, room);
    return;
  }
  if (room.state !== 'playing') return;
  g.time += dt;

  // Tancs: foc, reparació, girar, avançar i lliscar per les parets (eix X i Y per separat), disparar
  for (const tank of g.tanks) {
    if (!tank.alive) continue;
    const input = room.players.find((p) => p.id === tank.id)?.input || {};
    tank.shield = Math.max(0, tank.shield - dt);
    tank.turbo = Math.max(0, tank.turbo - dt);
    if (exted.has(tank.id) && tank.burn > 0 && tank.rep <= 0 && tank.ext > 0) { tank.ext--; tank.rep = REPAIR; }
    // Reparant: quiet, sense disparar i amb el foc aturat
    if (tank.rep > 0) {
      tank.rep -= dt;
      if (tank.rep <= EPS) {
        Object.assign(tank, { rep: 0, burn: 0, burnBy: null });
        event(io, room, { type: 'extinguished', id: tank.id });
      }
      continue;
    }
    if (tank.burn > 0) {
      tank.burn -= dt;
      if (tank.burn <= EPS) { kill(io, room, tank, tank.burnBy, tank.burnBy === null ? 'tempesta' : 'foc'); continue; }
    }
    tank.angle += TURN * (input.turn || 0) * dt;
    const v = SPEED * (tank.burn > 0 ? BURN_SLOW : 1) * (tank.turbo > 0 ? TURBO_BOOST : 1) * (input.move || 0) * dt;
    const nx = tank.x + Math.cos(tank.angle) * v;
    if (!blocked(room, tank, nx, tank.y)) tank.x = nx;
    const ny = tank.y + Math.sin(tank.angle) * v;
    if (!blocked(room, tank, tank.x, ny)) tank.y = ny;

    if (fired.has(tank.id) && g.bullets.filter((b) => b.owner === tank.id).length < cfg.maxBullets) {
      let shot = false;
      for (const da of tank.triple ? [-SPREAD, 0, SPREAD] : [0]) {
        const c = Math.cos(tank.angle + da), s = Math.sin(tank.angle + da);
        // Canó enganxat a la paret: la bala naixeria dins la paret, no es dispara
        if (pointInWall(g.map.walls, tank.x + c * 20, tank.y + s * 20)) continue;
        const max = tank.rebot > 0 ? Math.max(REBOT_BOUNCES, cfg.bounces) : cfg.bounces;
        if (tank.rebot > 0) tank.rebot--;
        g.bullets.push({ x: tank.x + c * 20, y: tank.y + s * 20, vx: c * cfg.bulletSpeed, vy: s * cfg.bulletSpeed, owner: tank.id, team: tank.team, age: 0, bounces: 0, max, shot: g.t });
        shot = true;
      }
      if (shot) tank.triple = false;
    }
  }

  // Bales: moure amb rebot per eixos, i caducar
  for (const b of g.bullets) {
    b.age += dt;
    let hit = false; // a una cantonada reboten els dos eixos però compta com 1 rebot
    const nx = b.x + b.vx * dt;
    if (pointInWall(g.map.walls, nx, b.y)) { b.vx = -b.vx; hit = true; } else b.x = nx;
    const ny = b.y + b.vy * dt;
    if (pointInWall(g.map.walls, b.x, ny)) { b.vy = -b.vy; hit = true; } else b.y = ny;
    if (hit) b.bounces++;
    if (b.bounces > (b.max ?? cfg.bounces) || b.age > BULLET_LIFE) b.dead = true;
  }

  // Bala contra bala
  for (let i = 0; i < g.bullets.length; i++) {
    for (let j = i + 1; j < g.bullets.length; j++) {
      const a = g.bullets[i], b = g.bullets[j];
      if (a.owner === b.owner && a.shot === b.shot) continue; // les 3 del tret triple neixen gairebé juntes
      if (!a.dead && !b.dead && dist2(a, b) < (2 * BULLET_R) ** 2) a.dead = b.dead = true;
    }
  }

  // Bala contra tanc (en equips travessa els companys; la pròpia sí que compta)
  for (const b of g.bullets) {
    if (b.dead) continue;
    for (const tank of g.tanks) {
      if (!tank.alive || (tank.id === b.owner && b.age < SELF_SAFE)) continue;
      if (cfg.teams && tank.id !== b.owner && tank.team && tank.team === b.team) continue;
      if (dist2(b, tank) < (R + BULLET_R) ** 2) {
        b.dead = true;
        hitTank(io, room, tank, b.owner);
        break;
      }
    }
  }
  g.bullets = g.bullets.filter((b) => !b.dead);

  // Power-ups: recollir i fer-ne aparèixer un cada 8 s
  for (const tank of g.tanks) {
    const i = tank.alive ? g.powerups.findIndex((k) => dist2(k, tank) < PU_PICK ** 2) : -1;
    if (i < 0) continue;
    const [{ tipus }] = g.powerups.splice(i, 1);
    POWER[tipus](tank);
    event(io, room, { type: 'pickup', id: tank.id, tipus });
  }
  if (cfg.powerups && (g.puT += dt) >= PU_EVERY - EPS) {
    g.puT -= PU_EVERY;
    const pt = g.powerups.length < PU_MAX && randomFloor(g.map, (q) =>
      g.tanks.every((t) => !t.alive || dist2(t, q) >= PU_FAR ** 2) && g.powerups.every((k) => dist2(k, q) >= T * T));
    if (pt) g.powerups.push({ tipus: PU_TYPES[Math.floor(Math.random() * PU_TYPES.length)], ...pt });
  }

  // Tempesta: als 60 s, cercle que es tanca en 30 s de tot el mapa a radi 60; fora s'encén
  if (cfg.storm && g.time >= STORM_AT) {
    g.storm ??= { ...randomFloor(g.map), r: 0 };
    const s = g.storm, r0 = Math.hypot(Math.max(s.x, MAP.W * T - s.x), Math.max(s.y, MAP.H * T - s.y));
    s.r = r0 + (STORM_R - r0) * Math.min(1, (g.time - STORM_AT) / STORM_CLOSE);
    for (const t of g.tanks) if (t.alive && t.burn <= 0 && t.rep <= 0 && dist2(t, s) > s.r ** 2) ignite(io, room, t, null);
  }

  // Reaparició (Rei): també dona tanc als que entren a mitja partida
  if (cfg.respawn) {
    g.sc ??= {};
    for (const p of room.players) {
      if (!p.connected || g.tanks.some((t) => t.id === p.id)) continue;
      g.tanks.push({ id: p.id, team: null, x: 0, y: 0, angle: 0, ...fresh(), alive: false, respawn: cfg.respawn });
      g.sc[p.id] ??= 0;
      p.waiting = false;
    }
    for (const tank of g.tanks) {
      if (tank.alive || !room.players.find((p) => p.id === tank.id)?.connected) continue;
      if ((tank.respawn -= dt) > EPS) continue;
      const spot = farSpawn(room, tank);
      if (spot) Object.assign(tank, spot, fresh());
    }
  }

  // Turó (Rei): canvia de lloc cada 25 s; qui hi és SOL suma 1 punt cada 2 s
  if (cfg.zone && g.zone) {
    if ((g.zoneT += dt) >= ZONE_MOVE - EPS) {
      g.zoneT -= ZONE_MOVE;
      const pt = randomFloor(g.map, (q) => dist2(q, g.zone) >= 160 ** 2) || randomFloor(g.map);
      if (pt) g.zone = { ...pt, r: ZONE_R };
    }
    const inside = g.tanks.filter((t) => t.alive && dist2(t, g.zone) < g.zone.r ** 2);
    const holder = inside.length === 1 ? inside[0].id : null;
    if (holder !== g.holder) { g.holder = holder; g.holdT = 0; }
    if (holder && (g.holdT += dt) >= ZONE_TICK - EPS) {
      g.holdT -= ZONE_TICK;
      g.sc[holder] = (g.sc[holder] || 0) + 1;
      const p = room.players.find((q) => q.id === holder);
      if (p) p.score = g.sc[holder];
      emitLobby(io, room);
      if (g.sc[holder] >= cfg.winScore) {
        room.state = 'game_over';
        event(io, room, { type: 'game_over', winner: holder });
      }
    }
  }

  checkRoundEnd(io, room);
}

// Sortida lliure més allunyada dels enemics vius
function farSpawn(room, tank) {
  const enemies = room.game.tanks.filter((o) => o.alive && o !== tank && (!o.team || o.team !== tank.team));
  let best = null, bestD = -1;
  for (const s of room.game.map.spawns) {
    if (blocked(room, tank, s.x, s.y)) continue;
    const d = Math.min(Infinity, ...enemies.map((o) => dist2(o, s)));
    if (d > bestD) { best = s; bestD = d; }
  }
  return best;
}

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
// flags: 1 crema, 2 reparant, 4 escut, 8 turbo, 16 rebot+, 32 triple
const flags = (t) => (t.burn > 0 ? 1 : 0) | (t.rep > 0 ? 2 : 0) | (t.shield > 0 ? 4 : 0) | (t.turbo > 0 ? 8 : 0) | (t.rebot > 0 ? 16 : 0) | (t.triple ? 32 : 0);

function snapshot(room) {
  const g = room.game || { t: 0, tanks: [], bullets: [] };
  const z = g.zone || g.storm;
  const fx = {};
  for (const t of g.tanks) if (t.burn > 0 || t.rep > 0) fx[t.id] = [r1(t.burn), r2(t.rep > 0 ? 1 - t.rep / REPAIR : 0)];
  const s = {
    t: r2(g.t),
    p: g.tanks.map((t) => [t.id, Math.round(t.x), Math.round(t.y), r2(t.angle), t.alive ? 1 : 0, flags(t), t.ext ?? 0]),
    b: g.bullets.map((b) => [Math.round(b.x), Math.round(b.y)]),
    s: room.state,
    k: (g.powerups || []).map((k) => [k.tipus, Math.round(k.x), Math.round(k.y)]),
    z: z ? [Math.round(z.x), Math.round(z.y), Math.round(z.r)] : null,
  };
  if (Object.keys(fx).length) s.fx = fx;
  if (g.sc) s.sc = g.sc;
  return s;
}

module.exports = { start, stop, toLobby, playerLeft, step, snapshot, cfgOf };
