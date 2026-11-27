// Bucle de joc: física, bales, rondes. Tot el temps és simulat (step amb dt) perquè els tests puguin avançar-lo a mà
const MAP = require('./map');

const R = 14;            // radi del tanc
const TURN = 3;          // rad/s
const SPEED = 110;       // px/s
const BULLET_R = 4;
const BULLET_SPEED = 260;
const BULLET_LIFE = 4;   // s
const MAX_BULLETS = 3;
const SELF_SAFE = 0.15;  // s que la bala pròpia ignora el seu tanc
const PHASE = 3;         // s de countdown i de round_end
const WIN_SCORE = 5;

const emit = (io, room, ev, data) => io.to(room.code).emit(ev, data);
const event = (io, room, data) => emit(io, room, 'event', data);
// require dins la funció: rooms.js ja requereix game.js
const emitLobby = (io, room) => require('./rooms').emitLobby(io, room);
const T = MAP.TILE;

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

function start(io, room) {
  stop(room);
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
  ready.forEach((p) => (p.waiting = false));
  const g = room.game;
  g.round++;
  g.map = MAP.generate(Date.now() + g.round);
  g.tanks = ready.map((p, i) => ({ id: p.id, ...g.map.spawns[i % g.map.spawns.length], alive: true }));
  g.bullets = [];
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
  tank.alive = false;
  event(io, room, { type: 'hit', victim: player.id, by: null });
  checkRoundEnd(io, room);
}

function checkRoundEnd(io, room) {
  if (room.state !== 'playing') return;
  const alive = room.game.tanks.filter((t) => t.alive);
  if (alive.length > 1) return;
  const winner = alive[0]?.id ?? null;
  const wp = room.players.find((p) => p.id === winner);
  if (wp) wp.score++;
  event(io, room, { type: 'round_end', winner });
  emitLobby(io, room);
  room.state = 'round_end';
  room.game.timer = PHASE;
}

function step(io, room, dt) {
  const g = room.game;
  if (!g) return;
  g.t += dt;

  // Flanc de foc: només dispara en false->true (també es llegeix fora de playing perquè no dispari en començar)
  const fired = new Set();
  for (const p of room.players) {
    const f = !!p.input?.fire;
    if (f && !p.lastFire) fired.add(p.id);
    p.lastFire = f;
  }

  if (room.state === 'countdown' || room.state === 'round_end') {
    g.timer -= dt;
    if (g.timer > 1e-9) return;
    if (room.state === 'countdown') { room.state = 'playing'; return; }
    const champ = room.players.find((p) => p.score >= WIN_SCORE);
    if (champ) {
      room.state = 'game_over';
      event(io, room, { type: 'game_over', winner: champ.id });
    } else newRound(io, room);
    return;
  }
  if (room.state !== 'playing') return;

  // Tancs: girar, avançar i lliscar per les parets (eix X i Y per separat)
  for (const tank of g.tanks) {
    if (!tank.alive) continue;
    const input = room.players.find((p) => p.id === tank.id)?.input || {};
    tank.angle += TURN * (input.turn || 0) * dt;
    const v = SPEED * (input.move || 0) * dt;
    const nx = tank.x + Math.cos(tank.angle) * v;
    if (!blocked(room, tank, nx, tank.y)) tank.x = nx;
    const ny = tank.y + Math.sin(tank.angle) * v;
    if (!blocked(room, tank, tank.x, ny)) tank.y = ny;

    if (fired.has(tank.id) && g.bullets.filter((b) => b.owner === tank.id).length < MAX_BULLETS) {
      const c = Math.cos(tank.angle), s = Math.sin(tank.angle);
      // Canó enganxat a la paret: la bala naixeria dins la paret, no es dispara
      if (!pointInWall(g.map.walls, tank.x + c * 20, tank.y + s * 20)) g.bullets.push({ x: tank.x + c * 20, y: tank.y + s * 20, vx: c * BULLET_SPEED, vy: s * BULLET_SPEED, owner: tank.id, age: 0, bounces: 0 });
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
    if (b.bounces > 1 || b.age > BULLET_LIFE) b.dead = true;
  }

  // Bala contra bala
  for (let i = 0; i < g.bullets.length; i++) {
    for (let j = i + 1; j < g.bullets.length; j++) {
      const a = g.bullets[i], b = g.bullets[j];
      if (!a.dead && !b.dead && dist2(a, b) < (2 * BULLET_R) ** 2) a.dead = b.dead = true;
    }
  }

  // Bala contra tanc
  for (const b of g.bullets) {
    if (b.dead) continue;
    for (const tank of g.tanks) {
      if (!tank.alive || (tank.id === b.owner && b.age < SELF_SAFE)) continue;
      if (dist2(b, tank) < (R + BULLET_R) ** 2) {
        tank.alive = false;
        b.dead = true;
        event(io, room, { type: 'hit', victim: tank.id, by: b.owner });
        break;
      }
    }
  }
  g.bullets = g.bullets.filter((b) => !b.dead);

  checkRoundEnd(io, room);
}

function snapshot(room) {
  const g = room.game || { t: 0, tanks: [], bullets: [] };
  return {
    t: Math.round(g.t * 100) / 100,
    p: g.tanks.map((t) => [t.id, Math.round(t.x), Math.round(t.y), Math.round(t.angle * 100) / 100, t.alive ? 1 : 0]),
    b: g.bullets.map((b) => [Math.round(b.x), Math.round(b.y)]),
    s: room.state,
  };
}

module.exports = { start, stop, toLobby, playerLeft, step, snapshot };
