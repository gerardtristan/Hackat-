// Prova automàtica: arrenca el servidor en local i simula una pantalla i diversos mòbils
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert');
const { io } = require('socket.io-client');

const PORT = 3300 + Math.floor(Math.random() * 500);
const URL = `http://localhost:${PORT}`;
const sockets = [];
let server;
let passed = 0;

// --- Ajudes ---
function connect() {
  const s = io(URL, { transports: ['websocket'], forceNew: true, reconnection: false });
  sockets.push(s);
  return s;
}
// Espera el primer esdeveniment ev que compleixi test (o falla per temps)
function wait(sock, ev, test = () => true, ms = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { sock.off(ev, fn); reject(new Error(`temps esgotat esperant ${ev}`)); }, ms);
    function fn(data) {
      if (!test(data)) return;
      clearTimeout(timer); sock.off(ev, fn); resolve(data);
    }
    sock.on(ev, fn);
  });
}
// Uneix un mòbil i retorna {sock, ok} o {sock, error}
async function join(code, name, sock = connect()) {
  const ok = wait(sock, 'join:ok').then((d) => ({ ok: d }));
  const err = wait(sock, 'join:error').then((d) => ({ error: d }));
  sock.emit('player:join', { code, name });
  const res = await Promise.race([ok, err]);
  return { sock, ...res };
}
async function newRoom() {
  const s = connect();
  const created = wait(s, 'room:created');
  s.emit('screen:create', {});
  const { code } = await created;
  return { screen: s, code };
}
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BIOMES = ['bosc', 'desert', 'neu', 'ruines', 'volca'];

function startServer() {
  return new Promise((resolve, reject) => {
    server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
      env: { ...process.env, PORT: String(PORT) },
    });
    const timer = setTimeout(() => reject(new Error('el servidor no arrenca')), 8000);
    server.stdout.on('data', (d) => { if (String(d).includes('Tankada')) { clearTimeout(timer); resolve(); } });
    server.stderr.on('data', (d) => process.stderr.write(d));
    server.on('exit', (c) => { if (c) reject(new Error(`servidor sortit amb codi ${c}`)); });
  });
}

// --- Proves ---
async function main() {
  await startServer();
  console.log(`Servidor a ${URL}`);

  let screen, code, lastLobby;
  await check('room:created amb codi de 4 lletres sense I ni O', async () => {
    ({ screen, code } = await newRoom());
    assert.match(code, /^[A-HJ-NP-Z]{4}$/);
    screen.on('lobby', (d) => (lastLobby = d));
  });

  const players = [];
  await check('join:ok amb 3 mòbils i colors diferents', async () => {
    for (const name of ['Anna', 'Biel', 'Carla']) {
      const r = await join(code.toLowerCase(), name); // el codi no distingeix majúscules
      assert.ok(r.ok, `join de ${name} ha fallat: ${JSON.stringify(r.error)}`);
      assert.strictEqual(r.ok.waiting, false);
      players.push({ name, sock: r.sock, ...r.ok });
    }
    assert.strictEqual(new Set(players.map((p) => p.color)).size, 3);
    assert.strictEqual(new Set(players.map((p) => p.id)).size, 3);
  });

  await check('lobby amb els 3 jugadors i camps del protocol', async () => {
    await sleep(100);
    assert.strictEqual(lastLobby.players.length, 3);
    for (const p of lastLobby.players) assert.deepStrictEqual(Object.keys(p).sort(), ['color', 'connected', 'id', 'name', 'score', 'team']);
  });

  await check('join:error no_room', async () => {
    assert.deepStrictEqual((await join('ZZZZ', 'Dani')).error, { reason: 'no_room' });
  });

  await check('join:error name_taken', async () => {
    assert.deepStrictEqual((await join(code, 'anna')).error, { reason: 'name_taken' });
  });

  await check('reconnexió pel nom conserva id i color', async () => {
    const biel = players[1];
    const gone = wait(screen, 'lobby', (d) => d.players.some((p) => p.id === biel.id && !p.connected));
    biel.sock.disconnect();
    await gone;
    const r = await join(code, 'Biel');
    assert.ok(r.ok, 'la reconnexió ha fallat');
    assert.strictEqual(r.ok.id, biel.id);
    assert.strictEqual(r.ok.color, biel.color);
    biel.sock = r.sock;
  });

  await check('join:error full al 9è jugador', async () => {
    const { code: code2 } = await newRoom(); // sala a part per no tocar la principal
    for (let i = 1; i <= 8; i++) assert.ok((await join(code2, `J${i}`)).ok, `J${i} no ha entrat`);
    assert.deepStrictEqual((await join(code2, 'J9')).error, { reason: 'full' });
  });

  await check('payloads invàlids no fan petar el servidor', async () => {
    const s = connect();
    s.emit('player:join', null);
    s.emit('player:join', 'hola');
    s.emit('input', 42);
    s.emit('game:start', null);
    await sleep(200);
    const r = await join(code, 'Prova');
    assert.ok(r.ok, 'el servidor no respon després de payloads dolents');
    r.sock.disconnect();
  });

  // --- Partida per socket ---
  let lastState, firstMap;
  screen.on('state', (d) => (lastState = d));
  const tankOf = (id) => lastState?.p.find((t) => t[0] === id);
  const anna = players[0], biel = players[1];

  await check('game:start envia map 24x14 i state en countdown', async () => {
    const map = wait(screen, 'map');
    const cd = wait(screen, 'state', (d) => d.s === 'countdown');
    screen.emit('game:start', {});
    const m = await map;
    assert.strictEqual(m.w, 24); assert.strictEqual(m.h, 14); assert.strictEqual(m.tile, 40);
    assert.strictEqual(m.walls.length, 14);
    assert.ok(m.walls.every((r) => r.length === 24 && /^[01]+$/.test(r)));
    assert.ok(BIOMES.includes(m.biome), `bioma desconegut: ${m.biome}`);
    assert.ok(Number.isFinite(m.seed), 'falta seed');
    assert.ok(Array.isArray(m.decor) && m.decor.every((d) => d.length === 5 && typeof d[0] === 'string'), 'decor mal format');
    assert.ok(!('spawns' in m), 'el missatge map no ha de portar spawns');
    firstMap = m;
    const s = await cd;
    assert.strictEqual(s.p.length, 3);
    for (const t of s.p) {
      assert.ok(Number.isInteger(t[1]) && Number.isInteger(t[2]), 'x i y han de ser enters');
      assert.strictEqual(t[3], Math.round(t[3] * 100) / 100, "l'angle ha de tenir 2 decimals");
    }
  });

  await check('countdown passa a playing en ~3 s', async () => {
    await wait(screen, 'state', (d) => d.s === 'playing', 4500);
  });

  await check('input move=1 canvia la posició', async () => {
    const before = tankOf(anna.id).slice();
    anna.sock.emit('input', { turn: 0, move: 1, fire: false });
    await sleep(400);
    anna.sock.emit('input', { turn: 0, move: 0, fire: false });
    const after = tankOf(anna.id);
    assert.ok(after[1] !== before[1] || after[2] !== before[2], 'el tanc no s\'ha mogut');
  });

  await check('fire crea una bala i mantenir-lo no en crea més', async () => {
    assert.strictEqual(lastState.b.length, 0);
    anna.sock.emit('input', { turn: 0, move: 0, fire: true });
    let max = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 500) { max = Math.max(max, lastState.b.length); await sleep(20); }
    assert.strictEqual(max, 1, `bales vistes: ${max}`);
    anna.sock.emit('input', { turn: 0, move: 0, fire: false });
  });

  let dani;
  await check('qui entra a mitja ronda espera (waiting) i no surt a state.p', async () => {
    const r = await join(code, 'Dani');
    assert.ok(r.ok); assert.strictEqual(r.ok.waiting, true);
    await sleep(100);
    assert.ok(!tankOf(r.ok.id), 'el jugador en espera no hauria de tenir tanc');
    dani = r;
  });

  await check('desconnectar-se en plena ronda mata el tanc; reconnexió pel nom', async () => {
    biel.sock.disconnect();
    await wait(screen, 'state', (d) => d.p.some((t) => t[0] === biel.id && !t[4]));
    const r = await join(code, 'Biel');
    assert.ok(r.ok); assert.strictEqual(r.ok.id, biel.id); assert.strictEqual(r.ok.color, biel.color);
    biel.sock = r.sock;
  });

  await check('game:restart posa els punts a zero i envia un map nou', async () => {
    const map = wait(screen, 'map');
    const lobby = wait(screen, 'lobby', (d) => d.players.every((p) => p.score === 0));
    screen.emit('game:restart', {});
    const [m2] = await Promise.all([map, lobby]);
    assert.notStrictEqual(m2.seed, firstMap.seed, 'la ronda nova ha de tenir un mapa nou');
    assert.notDeepStrictEqual(m2.walls, firstMap.walls, 'les parets haurien de canviar entre rondes');
    const s = await wait(screen, 'state', (d) => d.s === 'countdown');
    assert.ok(s.p.some((t) => t[0] === dani.ok.id), "el jugador en espera entra a la ronda nova");
  });

  // --- Proves unitàries del motor (temps simulat amb step) ---
  unitTests();
  for (const [name, fn] of unit) await check(name, fn);

  console.log(`\nTot correcte: ${passed} proves`);
}

const unit = [];
function unitTests() {
  const game = require('../server/game');
  const MAP = require('../server/map');
  const log = [];
  const fakeIo = { to: () => ({ emit: (ev, d) => log.push([ev, d]) }) };
  const DT = 1 / 30;
  const run = (room, secs) => { for (let i = 0; i < Math.round(secs / DT); i++) game.step(fakeIo, room, DT); };
  // Mapa conegut per a les proves de posició: només la vora
  const OPEN = Array.from({ length: 14 }, (_, r) => (r === 0 || r === 13 ? '1'.repeat(24) : '1' + '0'.repeat(22) + '1'));
  // Sala de prova amb n jugadors, ja en "playing"; open = mapa obert conegut en lloc de l'aleatori
  function unitRoom(n = 2, open = true, mode = 'classica') {
    const room = { code: 'UNIT', state: 'lobby', players: [], mode, teamScore: { groc: 0, blau: 0 } };
    for (let i = 0; i < n; i++) room.players.push({ id: `u${i + 1}`, name: `U${i + 1}`, color: '#fff', score: 0, connected: true, waiting: false, team: mode === 'equips' ? (i % 2 ? 'blau' : 'groc') : null, input: { turn: 0, move: 0, fire: false, ext: false } });
    game.start(fakeIo, room);
    game.stop(room); // sense bucle real: avancem a mà
    run(room, 3.1);
    assert.strictEqual(room.state, 'playing');
    if (open) room.game.map = { ...room.game.map, walls: OPEN };
    return room;
  }
  const tank = (room, id) => room.game.tanks.find((t) => t.id === id);
  const place = (room, id, x, y, angle) => Object.assign(tank(room, id), { x, y, angle });
  // Distància mínima del centre a qualsevol rajola de paret
  function wallDist(walls, x, y) {
    let best = Infinity;
    walls.forEach((row, r) => [...row].forEach((c, col) => {
      if (c !== '1') return;
      const dx = x - Math.max(col * 40, Math.min(x, col * 40 + 40));
      const dy = y - Math.max(r * 40, Math.min(y, r * 40 + 40));
      best = Math.min(best, Math.hypot(dx, dy));
    }));
    return best;
  }

  unit.push(['generate(): 500 llavors donen mapes vàlids en < 1 s', async () => {
    // Temps de CPU del procés (no de rellotge): no falla si altres processos carreguen la màquina
    const c0 = process.cpuUsage();
    const maps = [];
    for (let s = 1; s <= 500; s++) maps.push(MAP.generate(s));
    const c = process.cpuUsage(c0);
    const ms = Math.round((c.user + c.system) / 1000);
    assert.ok(ms < 1000, `500 mapes han trigat ${ms} ms de CPU`);
    for (const m of maps) {
      const W = m.walls, at = (r, c) => W[r][c];
      const tag = `llavor ${m.seed}`;
      assert.strictEqual(W.length, 14, tag);
      assert.ok(W.every((r) => r.length === 24 && /^[01]+$/.test(r)), tag);
      assert.ok(BIOMES.includes(m.biome), tag);
      // Vora tancada i simetria puntual
      for (let c = 0; c < 24; c++) assert.ok(at(0, c) === '1' && at(13, c) === '1', `${tag}: vora`);
      for (let r = 0; r < 14; r++) assert.ok(at(r, 0) === '1' && at(r, 23) === '1', `${tag}: vora`);
      for (let r = 0; r < 14; r++) for (let c = 0; c < 24; c++) assert.strictEqual(at(r, c), at(13 - r, 23 - c), `${tag}: simetria`);
      // Percentatge de parets interiors
      let inner = 0, floor = [];
      for (let r = 1; r < 13; r++) for (let c = 1; c < 23; c++) at(r, c) === '1' ? inner++ : floor.push([r, c]);
      const pct = inner / 264;
      assert.ok(pct >= 0.12 && pct <= 0.22, `${tag}: ${Math.round(pct * 100)}% de parets`);
      // Terra connectat (flood fill)
      const seen = new Set([floor[0].join()]), stack = [floor[0]];
      while (stack.length) {
        const [r, c] = stack.pop();
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${r + dr},${c + dc}`;
          if (at(r + dr, c + dc) === '0' && !seen.has(k)) { seen.add(k); stack.push([r + dr, c + dc]); }
        }
      }
      assert.strictEqual(seen.size, floor.length, `${tag}: terra no connectat`);
      // Passadissos d'almenys 2: cada rajola de terra és dins un quadrat 2x2 de terra
      const free2 = (r, c) => at(r, c) === '0' && at(r + 1, c) === '0' && at(r, c + 1) === '0' && at(r + 1, c + 1) === '0';
      for (const [r, c] of floor) assert.ok(free2(r, c) || free2(r - 1, c) || free2(r, c - 1) || free2(r - 1, c - 1), `${tag}: passadís estret a (${r},${c})`);
      // 8 spawns sobre terra, separats >= 160 px
      assert.strictEqual(m.spawns.length, 8, tag);
      for (const s of m.spawns) assert.ok(wallDist(W, s.x, s.y) >= 14, `${tag}: spawn dins paret`);
      for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
        assert.ok(Math.hypot(m.spawns[i].x - m.spawns[j].x, m.spawns[i].y - m.spawns[j].y) >= 160, `${tag}: spawns massa a prop`);
      }
    }
  }]);

  unit.push(['cap tanc travessa parets (mapes aleatoris, 8 direccions, 6 s)', async () => {
    for (let a = 0; a < 8; a++) {
      const room = unitRoom(8, false);
      room.players.forEach((p) => (p.input = { turn: 0, move: 1, fire: false }));
      room.game.tanks.forEach((t) => (t.angle = (a * Math.PI) / 4));
      for (let i = 0; i < 180; i++) {
        game.step(fakeIo, room, DT);
        for (const t of room.game.tanks) assert.ok(wallDist(room.game.map.walls, t.x, t.y) >= 14 - 0.01, `tanc dins la paret a (${t.x},${t.y})`);
      }
    }
  }]);

  unit.push(['màxim 3 bales vives per tanc', async () => {
    const room = unitRoom(2);
    place(room, 'u1', 300, 300, Math.PI / 2);
    place(room, 'u2', 860, 460, 0); // lluny de la línia de tir
    const p = room.players[0];
    for (let i = 0; i < 5; i++) {
      p.input.fire = true; run(room, DT);
      p.input.fire = false; run(room, DT);
    }
    assert.strictEqual(room.game.bullets.filter((b) => b.owner === 'u1').length, 3);
  }]);

  unit.push(['caos: un impacte mata, event hit i round_end amb punt', async () => {
    const room = unitRoom(2, true, 'caos');
    place(room, 'u1', 200, 80, 0);
    place(room, 'u2', 320, 80, Math.PI);
    log.length = 0;
    room.players[0].input.fire = true;
    run(room, 1);
    assert.ok(log.some(([ev, d]) => ev === 'event' && d.type === 'hit' && d.victim === 'u2' && d.by === 'u1'), 'falta event hit');
    assert.strictEqual(tank(room, 'u2').alive, false);
    assert.ok(log.some(([ev, d]) => ev === 'event' && d.type === 'round_end' && d.winner === 'u1'), 'falta round_end');
    assert.strictEqual(room.players[0].score, 1);
    assert.strictEqual(room.state, 'round_end');
    log.length = 0;
    run(room, 3.1);
    assert.strictEqual(room.state, 'countdown');
    assert.ok(log.some(([ev]) => ev === 'map'), 'cada ronda nova envia map');
  }]);

  unit.push(['caos: la bala pròpia també mata (després de 0,15 s)', async () => {
    const room = unitRoom(2, true, 'caos');
    place(room, 'u1', 300, 200, -Math.PI / 2); // dispara amunt, rebota i torna
    place(room, 'u2', 860, 460, 0);
    room.players[0].input.fire = true;
    run(room, 2);
    assert.strictEqual(tank(room, 'u1').alive, false);
  }]);

  unit.push(['caos: game_over a 5 punts', async () => {
    const room = unitRoom(2, true, 'caos');
    room.players[0].score = 4;
    place(room, 'u1', 200, 80, 0);
    place(room, 'u2', 320, 80, Math.PI);
    log.length = 0;
    room.players[0].input.fire = true;
    run(room, 4.5);
    assert.ok(log.some(([ev, d]) => ev === 'event' && d.type === 'game_over' && d.winner === 'u1'), 'falta game_over');
    assert.strictEqual(room.state, 'game_over');
  }]);

  unit.push(['amb <2 connectats la sala torna a lobby i ho avisa amb state s:"lobby"', async () => {
    const room = unitRoom(2);
    room.players[1].connected = false;
    log.length = 0;
    game.playerLeft(fakeIo, room, room.players[1]);
    run(room, 3.1); // round_end -> ronda nova sense prou jugadors
    assert.strictEqual(room.state, 'lobby');
    assert.ok(log.some(([ev, d]) => ev === 'state' && d.s === 'lobby'), 'falta state amb s:"lobby"');
  }]);

  // --- Foc i extintor (Clàssica) ---
  const evs = (type) => log.filter(([ev, d]) => ev === 'event' && d.type === type).map(([, d]) => d);
  const tap = (room, id, key) => { const p = room.players.find((q) => q.id === id); p.input[key] = true; run(room, DT); p.input[key] = false; run(room, DT); };
  // A (u1) dispara a B (u2) a 120 px en línia recta
  function duel(mode = 'classica', n = 2) {
    const room = unitRoom(n, true, mode);
    place(room, 'u1', 200, 80, 0);
    place(room, 'u2', 320, 80, Math.PI);
    for (let i = 3; i <= n; i++) place(room, `u${i}`, 860, 460 - (i - 3) * 60, 0);
    log.length = 0;
    return room;
  }

  unit.push(['foc: el primer impacte encén el tanc (no el mata)', async () => {
    const room = duel();
    tap(room, 'u1', 'fire');
    run(room, 0.6);
    const b = tank(room, 'u2');
    assert.ok(b.alive, 'el primer impacte no ha de matar');
    assert.ok(b.burn > 0, 'el tanc hauria de cremar');
    assert.ok(evs('burn').some((d) => d.victim === 'u2' && d.by === 'u1'), 'falta event burn');
  }]);

  unit.push(['foc: sense extintor explota als 5 s (kill per foc)', async () => {
    const room = duel();
    tap(room, 'u1', 'fire');
    run(room, 0.6);
    assert.ok(tank(room, 'u2').alive);
    run(room, 5);
    assert.strictEqual(tank(room, 'u2').alive, false);
    assert.ok(evs('kill').some((d) => d.victim === 'u2' && d.by === 'u1' && d.causa === 'foc'), 'falta kill per foc');
  }]);

  unit.push(['extintor: 2,5 s quiet reparant i després sencer', async () => {
    const room = duel();
    tap(room, 'u1', 'fire');
    run(room, 0.6);
    const b = tank(room, 'u2');
    const ext0 = b.ext;
    assert.strictEqual(ext0, 2, 'cada ronda comença amb 2 càrregues');
    tap(room, 'u2', 'ext');
    assert.ok(b.rep > 0, 'hauria de començar a reparar');
    assert.strictEqual(b.ext, ext0 - 1);
    const p = room.players[1];
    p.input = { turn: 1, move: 1, fire: false, ext: false };
    const [x, y, a] = [b.x, b.y, b.angle];
    run(room, 2.3);
    assert.ok(b.x === x && b.y === y && b.angle === a, 'mentre repara no es pot moure ni girar');
    run(room, 0.4);
    assert.ok(b.alive && b.burn === 0 && b.rep === 0, 'després de reparar ha d\'estar sencer');
    assert.ok(evs('extinguished').some((d) => d.id === 'u2'), 'falta event extinguished');
    run(room, 0.3);
    assert.ok(b.x !== x || b.y !== y, 'després de reparar es pot tornar a moure');
  }]);

  unit.push(['extintor: un impacte mentre repara = mort', async () => {
    const room = duel();
    tap(room, 'u1', 'fire');
    run(room, 0.6);
    tap(room, 'u2', 'ext');
    assert.ok(tank(room, 'u2').rep > 0);
    tap(room, 'u1', 'fire');
    run(room, 0.6);
    assert.strictEqual(tank(room, 'u2').alive, false);
  }]);

  unit.push(['extintor: les càrregues s\'acaben a 2', async () => {
    const room = duel();
    const b = tank(room, 'u2');
    for (let i = 0; i < 2; i++) {
      Object.assign(b, { burn: 5, burnBy: 'u1' });
      tap(room, 'u2', 'ext');
      assert.ok(b.rep > 0, `la càrrega ${i + 1} hauria de funcionar`);
      run(room, 2.7);
      assert.strictEqual(b.burn, 0);
    }
    assert.strictEqual(b.ext, 0);
    Object.assign(b, { burn: 5, burnBy: 'u1' });
    tap(room, 'u2', 'ext');
    assert.strictEqual(b.rep, 0, 'sense càrregues no es pot reparar');
  }]);

  // --- Power-ups ---
  const pickup = (room, id, tipus) => { const t = tank(room, id); room.game.powerups.push({ tipus, x: t.x, y: t.y }); run(room, DT * 2); };

  unit.push(['power-up escut: absorbeix un impacte', async () => {
    const room = duel();
    pickup(room, 'u2', 'escut');
    assert.ok(tank(room, 'u2').shield > 0, 'hauria de tenir escut');
    assert.ok(evs('pickup').some((d) => d.id === 'u2' && d.tipus === 'escut'), 'falta event pickup');
    tap(room, 'u1', 'fire');
    run(room, 0.6);
    const b = tank(room, 'u2');
    assert.ok(b.alive && b.burn === 0, "l'escut hauria d'absorbir l'impacte");
    assert.ok(!(b.shield > 0), "l'escut s'ha de gastar");
  }]);

  unit.push(['power-up turbo: +50% de velocitat', async () => {
    const dist = (turbo) => {
      const room = unitRoom(2);
      place(room, 'u1', 100, 280, 0);
      place(room, 'u2', 860, 100, 0);
      if (turbo) pickup(room, 'u1', 'turbo');
      const t = tank(room, 'u1'), x0 = t.x;
      room.players[0].input.move = 1;
      run(room, 1);
      return t.x - x0;
    };
    const ratio = dist(true) / dist(false);
    assert.ok(ratio > 1.4 && ratio < 1.6, `ràtio de velocitat ${ratio.toFixed(2)}`);
  }]);

  unit.push(['power-up rebot+: la bala sobreviu al 2n rebot', async () => {
    const alive = (rebot) => {
      const room = unitRoom(2);
      place(room, 'u1', 200, 280, -Math.PI / 2 + 0.4);
      place(room, 'u2', 860, 460, 0);
      if (rebot) pickup(room, 'u1', 'rebot');
      tap(room, 'u1', 'fire');
      run(room, 3.4);
      return room.game.bullets.filter((b) => b.owner === 'u1').length;
    };
    assert.strictEqual(alive(false), 0, 'sense rebot+ la bala mor al 2n impacte');
    assert.strictEqual(alive(true), 1, 'amb rebot+ la bala continua');
  }]);

  unit.push(['power-up triple i extintor', async () => {
    const room = unitRoom(2);
    place(room, 'u1', 300, 300, Math.PI / 2);
    place(room, 'u2', 860, 100, 0);
    pickup(room, 'u1', 'triple');
    tap(room, 'u1', 'fire');
    assert.strictEqual(room.game.bullets.filter((b) => b.owner === 'u1').length, 3, 'el tret triple fa 3 bales');
    const e0 = tank(room, 'u1').ext;
    pickup(room, 'u1', 'extintor');
    assert.strictEqual(tank(room, 'u1').ext, e0 + 1);
  }]);

  unit.push(['tempesta: als 60 s encén els de fora', async () => {
    const room = unitRoom(2);
    room.game.time = 59.9;
    log.length = 0;
    let burned = false;
    for (let i = 0; i < 40 * 30 && !burned; i++) {
      game.step(fakeIo, room, DT);
      burned = evs('burn').some((d) => d.by === null);
      // Ningú no ha de morir abans d'hora: si cremen, reparem a mà perquè la ronda continuï
      room.game.tanks.forEach((t) => { if (t.burn > 0 && !burned) t.burn = 0; });
    }
    assert.ok(room.game.storm, 'hauria d\'haver-hi tempesta');
    assert.ok(burned, 'la tempesta hauria d\'encendre algú de fora');
  }]);

  unit.push(['equips: sense foc amic i guanya l\'equip', async () => {
    const room = duel('equips', 3); // u1 groc, u2 blau, u3 groc
    place(room, 'u3', 320, 80, Math.PI); // company de u1 a la línia de tir
    place(room, 'u2', 860, 460, 0);
    tap(room, 'u1', 'fire');
    run(room, 0.6);
    const c = tank(room, 'u3');
    assert.ok(c.alive && c.burn === 0, 'una bala no fa mal a un company');
    tank(room, 'u2').alive = false; // només queda l'equip groc
    run(room, DT * 2);
    const end = evs('round_end').pop();
    assert.ok(end && end.team === 'groc', 'hauria de guanyar l\'equip groc');
    assert.strictEqual(room.teamScore.groc, 1);
    assert.ok(room.players[0].score === 1 && room.players[2].score === 1, 'cada membre suma 1');
  }]);

  unit.push(['rei: punts sol a la zona i reaparició als 3 s', async () => {
    const room = unitRoom(2, true, 'rei');
    room.game.time = 0;
    const z = room.game.zone;
    assert.ok(z && z.r === 70, 'hauria d\'haver-hi una zona de radi 70');
    room.game.zone = { ...z, x: 480, y: 280 };
    place(room, 'u1', 480, 280, 0);
    place(room, 'u2', 860, 460, 0);
    run(room, 2.2);
    assert.ok((room.game.sc.u1 || 0) >= 1, 'sol a la zona hauria de sumar');
    const s = room.game.sc.u1;
    place(room, 'u2', 500, 290, 0);
    run(room, 2.2);
    assert.strictEqual(room.game.sc.u1, s, 'amb dos a la zona ningú suma');
    Object.assign(tank(room, 'u2'), { burn: 0.05, burnBy: 'u1' });
    run(room, 0.3);
    assert.strictEqual(tank(room, 'u2').alive, false);
    run(room, 3.2);
    assert.strictEqual(tank(room, 'u2').alive, true, 'hauria de reaparèixer');
  }]);

  unit.push(['caos: bales a 320 px/s, 4 rebots i màxim 5', async () => {
    const modes = require('../server/modes');
    assert.strictEqual(modes.caos.bounces, 4);
    assert.strictEqual(modes.caos.bulletSpeed, 320);
    assert.strictEqual(modes.caos.maxBullets, 5);
    const room = unitRoom(2, true, 'caos');
    place(room, 'u1', 200, 280, -Math.PI / 2 + 0.4);
    place(room, 'u2', 860, 460, 0);
    tap(room, 'u1', 'fire');
    run(room, 2.8); // ja ha rebotat 2 cops
    assert.strictEqual(room.game.bullets.length, 1, 'en caos la bala sobreviu a més d\'1 rebot');
    for (let i = 0; i < 7; i++) tap(room, 'u1', 'fire');
    assert.strictEqual(room.game.bullets.filter((b) => b.owner === 'u1').length, 5);
  }]);

  unit.push(['desconnexió en plena ronda mata el tanc', async () => {
    const room = unitRoom(3);
    game.playerLeft(fakeIo, room, room.players[2]);
    assert.strictEqual(tank(room, 'u3').alive, false);
    assert.strictEqual(room.state, 'playing');
  }]);
}

main()
  .catch((e) => { console.error('\nFALLA:', e.message); process.exitCode = 1; })
  .finally(() => { sockets.forEach((s) => s.close()); server?.kill(); });
