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
  const s = io(URL + '/ales', { transports: ['websocket'], forceNew: true, reconnection: false });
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

function startServer() {
  return new Promise((resolve, reject) => {
    server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
      env: { ...process.env, PORT: String(PORT) },
    });
    const timer = setTimeout(() => reject(new Error('el servidor no arrenca')), 20000);
    server.stdout.on('data', (d) => { if (String(d).includes('Ales de Cendra')) { clearTimeout(timer); resolve(); } });
    server.stderr.on('data', (d) => process.stderr.write(d));
    server.on('exit', (c) => { if (c) reject(new Error(`servidor sortit amb codi ${c}`)); });
  });
}

// --- Proves ---
async function main() {
  await startServer();
  console.log(`Servidor a ${URL}`);

  await check('rutes /ales/, /ales/screen, /ales/play, /ales/health i /ales/debug/map', async () => {
    for (const p of ['/ales/', '/ales', '/ales/screen', '/ales/play', '/ales/shared/terrain.js']) assert.strictEqual((await fetch(URL + p)).status, 200, p);
    assert.strictEqual(await (await fetch(URL + '/ales/health')).text(), 'ok');
    const m = await (await fetch(URL + '/ales/debug/map?seed=1')).json();
    assert.strictEqual(m.seed, 1);
    assert.strictEqual(m.h.length, 64 * 64);
  });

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

  await check('lobby amb els 3 jugadors, camps del protocol i mode', async () => {
    await sleep(100);
    assert.strictEqual(lastLobby.mode, 'classica');
    assert.strictEqual(lastLobby.players.length, 3);
    for (const p of lastLobby.players) assert.deepStrictEqual(Object.keys(p).sort(), ['color', 'connected', 'id', 'name', 'score']);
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
    s.emit('input', { yaw: 'x', pitch: 9, fire: 'sí', ext: 1 });
    s.emit('game:start', null);
    await sleep(200);
    const r = await join(code, 'Prova');
    assert.ok(r.ok, 'el servidor no respon després de payloads dolents');
    r.sock.disconnect();
  });

  await check('game:start pel socket: map i state en countdown', async () => {
    const map = wait(players[0].sock, 'map');
    const st = wait(players[0].sock, 'state', (d) => d.s === 'countdown');
    screen.emit('game:start', { mode: 'classica' });
    const m = await map;
    assert.deepStrictEqual(Object.keys(m).sort(), ['biome', 'bridges', 'res', 'rings', 'seed', 'size']);
    const s = await st;
    assert.strictEqual(s.p.length, 3);
    assert.strictEqual(s.p[0].length, 10);
  });

  // --- Proves unitàries (sense xarxa, temps simulat amb step) ---
  for (const [name, fn] of unitTests()) await check(name, fn);

  console.log(`\n${passed} proves superades`);
}

function unitTests() {
  const TERRAIN = require('../public/shared/terrain');
  const game = require('../server/game');
  const tests = [];
  const log = [];
  const fakeIo = { to: () => ({ emit: (ev, d) => log.push([ev, d]) }) };
  const DT = 1 / 30;
  const run = (room, secs) => { for (let i = 0; i < Math.round(secs / DT); i++) game.step(fakeIo, room, DT); };
  const events = (t) => log.filter(([ev, d]) => ev === 'event' && d.t === t).map(([, d]) => d);
  // Terreny pla a altura 10 i sense ponts, per a proves de posició previsibles
  const FLAT = { ...TERRAIN.generate(1), h: new Float32Array(64 * 64).fill(10), bridges: [] };
  // Sala de prova amb n jugadors, ja en "playing"
  function unitRoom(n = 2) {
    const room = { code: 'UNIT', state: 'lobby', players: [] };
    for (let i = 0; i < n; i++) room.players.push({ id: `u${i + 1}`, name: `U${i + 1}`, color: '#fff', score: 0, connected: true, waiting: false, input: { yaw: 0, pitch: 0, fire: false, ext: false } });
    game.start(fakeIo, room);
    game.stop(room); // sense bucle real: avancem a mà
    room.game.terrain = FLAT;
    run(room, 3.05);
    assert.strictEqual(room.state, 'playing');
    return room;
  }
  const plane = (room, id) => room.game.planes.find((p) => p.id === id);
  const place = (room, id, o) => Object.assign(plane(room, id), { pitch: 0, ...o });
  const input = (room, id, o) => Object.assign(room.players.find((p) => p.id === id).input, o);

  tests.push(['terrain: determinista, altures 0-70, 2-3 ponts, decor 25-60, 500 llavors', async () => {
    assert.strictEqual(JSON.stringify(TERRAIN.generate(42)), JSON.stringify(TERRAIN.generate(42)));
    assert.notStrictEqual(JSON.stringify(TERRAIN.generate(42).h), JSON.stringify(TERRAIN.generate(43).h));
    const t0 = Date.now();
    for (let s = 1; s <= 500; s++) {
      const t = TERRAIN.generate(s);
      assert.strictEqual(t.h.length, 64 * 64);
      assert.ok(t.h.every((v) => v >= 0 && v <= 70), `altura fora de rang (llavor ${s})`);
      assert.ok(t.bridges.length >= 2 && t.bridges.length <= 3);
      for (const b of t.bridges) assert.ok(b.y >= 15 && b.y <= 20 && TERRAIN.heightAt(t, b.x, b.z) < 5, 'pont fora del riu');
      assert.ok(t.decor.length >= 25 && t.decor.length <= 60);
    }
    const ms = Date.now() - t0;
    // Contracte: < 1 s. Amb la màquina molt carregada pot passar-se; només avisem
    if (ms > 1000) console.log(`  (avís: 500 llavors han trigat ${ms} ms)`);
  }]);

  tests.push(['terrain: heightAt bilineal, vores i bridgeHit', async () => {
    const t = TERRAIN.generate(5), S = 400 / 63;
    assert.strictEqual(TERRAIN.heightAt(t, 0, 0), t.h[0]);
    assert.ok(Math.abs(TERRAIN.heightAt(t, 3 * S, 2 * S) - t.h[2 * 64 + 3]) < 1e-4);
    assert.ok(Math.abs(TERRAIN.heightAt(t, 3.5 * S, 2 * S) - (t.h[2 * 64 + 3] + t.h[2 * 64 + 4]) / 2) < 1e-4);
    assert.strictEqual(TERRAIN.heightAt(t, -100, -100), t.h[0]);
    assert.strictEqual(TERRAIN.heightAt(t, 999, 999), t.h[64 * 64 - 1]);
    const b = t.bridges[0];
    assert.ok(TERRAIN.bridgeHit(t, b.x, b.y, b.z, 3));
    assert.ok(!TERRAIN.bridgeHit(t, b.x, b.y - 8, b.z, 3), 'per sota del pont s\'hi ha de poder passar');
  }]);

  tests.push(['game:start emet map i state en countdown; aparició en cercle, sense moure\'s', async () => {
    log.length = 0;
    const room = { code: 'UNIT', state: 'lobby', players: [] };
    for (let i = 0; i < 4; i++) room.players.push({ id: `u${i + 1}`, connected: true, score: 0, input: { yaw: 1, pitch: 1 } });
    game.start(fakeIo, room);
    game.stop(room);
    assert.strictEqual(room.state, 'countdown');
    assert.ok(log.some(([ev, d]) => ev === 'map' && d.size === 400 && d.res === 64 && Array.isArray(d.rings)));
    const s = game.snapshot(room);
    assert.strictEqual(s.s, 'countdown');
    for (const [, x, y, z, yaw, , , alive, flags, ext] of s.p) {
      assert.ok(Math.abs(Math.hypot(x - 200, z - 200) - 120) < 0.2);
      assert.ok(y >= 60 && alive === 1 && (flags & 32) && ext === 2);
      // tangent: perpendicular al radi
      assert.ok(Math.abs((x - 200) * Math.cos(yaw) + (z - 200) * Math.sin(yaw)) < 2);
    }
    const before = JSON.stringify(s.p);
    run(room, 1);
    assert.strictEqual(JSON.stringify(game.snapshot(room).p), before, 'en countdown no es mou');
  }]);

  tests.push(['l\'avió avança ~40 u/s i s\'auto-anivella', async () => {
    const room = unitRoom();
    place(room, 'u1', { x: 100, y: 60, z: 200, yaw: 0, pitch: 0.5 });
    run(room, 1);
    const p = plane(room, 'u1');
    assert.ok(p.pitch === 0, 'pitch torna a 0 sense entrada');
    const moved = Math.hypot(p.x - 100, p.y - 60, p.z - 200);
    assert.ok(Math.abs(moved - 40) < 1.5, `ha recorregut ${moved}`);
  }]);

  tests.push(['no passa del sostre i el pitch no passa de 45°', async () => {
    const room = unitRoom();
    place(room, 'u1', { x: 100, y: 110, z: 200, yaw: 0 });
    input(room, 'u1', { pitch: 1 });
    run(room, 2);
    const p = plane(room, 'u1');
    assert.ok(p.y <= 120 && p.y > 119);
    assert.ok(Math.abs(p.pitch - Math.PI / 4) < 1e-6);
  }]);

  tests.push(['a la vora gira sol cap al centre', async () => {
    const room = unitRoom();
    place(room, 'u1', { x: 385, y: 60, z: 200, yaw: 0 });
    run(room, 3);
    const p = plane(room, 'u1');
    assert.ok(p.alive && p.x < 385 && p.x <= 400);
  }]);

  tests.push(['xocar amb el terra el tomba (crash terra) i acaba la ronda', async () => {
    const room = unitRoom();
    log.length = 0;
    place(room, 'u1', { x: 100, y: 12, z: 100, yaw: 0, pitch: -0.5 });
    input(room, 'u1', { pitch: -1 });
    run(room, 0.5);
    assert.strictEqual(plane(room, 'u1').alive, false);
    assert.deepStrictEqual(events('crash')[0], { t: 'crash', victim: 'u1', cause: 'terra' });
    assert.deepStrictEqual(room.game.k[0], [null, 'u1']);
    const end = log.find(([ev]) => ev === 'round:end')[1];
    assert.deepStrictEqual(end, { winner: 'u2', scores: { u1: 0, u2: 1 } });
    assert.strictEqual(room.state, 'round_end');
    assert.deepStrictEqual(game.snapshot(room).sc, { u1: 0, u2: 1 });
  }]);

  tests.push(['dos avions que es toquen cauen tots dos (empat: winner null)', async () => {
    const room = unitRoom();
    log.length = 0;
    place(room, 'u1', { x: 100, y: 60, z: 200, yaw: 0 });
    place(room, 'u2', { x: 104, y: 60, z: 200, yaw: Math.PI });
    run(room, DT);
    assert.strictEqual(events('crash').filter((e) => e.cause === 'avio').length, 2);
    assert.strictEqual(log.find(([ev]) => ev === 'round:end')[1].winner, null);
  }]);

  tests.push(['una bala tomba un altre avió (hit + kill), no abans de 3 s d\'invulnerabilitat', async () => {
    const room = unitRoom(3);
    log.length = 0;
    place(room, 'u1', { x: 100, y: 60, z: 200, yaw: 0 });
    place(room, 'u2', { x: 160, y: 60, z: 200, yaw: 0 }); // fuig a 40 u/s; la bala va a 160
    place(room, 'u3', { x: 100, y: 60, z: 350, yaw: 0 });
    input(room, 'u1', { fire: true });
    run(room, 1);
    assert.strictEqual(plane(room, 'u2').alive, true, 'invulnerable el primer segon');
    room.game.playT = 3;
    place(room, 'u1', { x: 100, y: 60, z: 200, yaw: 0 });
    place(room, 'u2', { x: 160, y: 60, z: 200, yaw: 0 });
    room.game.bullets = [];
    run(room, 1);
    assert.strictEqual(plane(room, 'u2').alive, false);
    assert.strictEqual(plane(room, 'u1').alive, true, 'la bala pròpia s\'ignora');
    assert.deepStrictEqual(events('hit')[0], { t: 'hit', victim: 'u2', by: 'u1', shield: false });
    assert.deepStrictEqual(events('kill')[0], { t: 'kill', victim: 'u2', by: 'u1' });
    assert.ok(room.game.k.some(([k, v]) => k === 'u1' && v === 'u2'));
    assert.ok(game.snapshot(room).b.every((b) => b.length === 3));
  }]);

  tests.push(['desconnexió: crash desconnexio; game:end a 5 punts', async () => {
    const room = unitRoom();
    log.length = 0;
    room.players[0].score = 4;
    game.playerLeft(fakeIo, room, room.players[1]);
    assert.deepStrictEqual(events('crash')[0], { t: 'crash', victim: 'u2', cause: 'desconnexio' });
    assert.strictEqual(log.find(([ev]) => ev === 'round:end')[1].winner, 'u1');
    run(room, 3.1);
    assert.strictEqual(room.state, 'game_over');
    assert.deepStrictEqual(log.find(([ev]) => ev === 'game:end')[1], { winner: 'u1', scores: { u1: 5, u2: 0 } });
  }]);

  tests.push(['ronda nova amb mapa nou; amb menys de 2 connectats torna al lobby', async () => {
    const room = unitRoom();
    room.game.planes[0].alive = false;
    run(room, DT);
    assert.strictEqual(room.state, 'round_end');
    log.length = 0;
    run(room, 3.1);
    assert.strictEqual(room.state, 'countdown');
    assert.ok(log.some(([ev]) => ev === 'map'));
    room.players[1].connected = false;
    run(room, 3.1);
    room.game.terrain = FLAT;
    game.playerLeft(fakeIo, room, room.players[1]);
    run(room, DT);
    assert.strictEqual(room.state, 'round_end');
    run(room, 3.1);
    assert.strictEqual(room.state, 'lobby');
  }]);

  // --- Onada 3: foc, extintor, power-ups, pont i tempesta ---
  const flags = (room, id) => game.snapshot(room).p.find((q) => q[0] === id)[8];
  // Un tret de by que arriba a victim el tick següent
  function shoot(room, by = 'u2', victim = 'u1') {
    const v = plane(room, victim);
    room.game.bullets.push({ x: v.x - 2, y: v.y, z: v.z, vx: 160, vy: 0, vz: 0, owner: by, age: 0 });
  }
  // 3 avions separats (la ronda no s'acaba quan en cau un), invulnerabilitat passada
  function fireRoom() {
    const room = unitRoom(3);
    room.game.playT = 3;
    place(room, 'u1', { x: 100, y: 60, z: 100, yaw: 0 });
    place(room, 'u2', { x: 100, y: 60, z: 300, yaw: 0 });
    place(room, 'u3', { x: 100, y: 60, z: 200, yaw: 0 }); // tots en paral·lel, no es troben
    log.length = 0;
    return room;
  }

  tests.push(['foc: el primer impacte encén (burn, flag 1) i el segon tomba (kill)', async () => {
    const room = fireRoom();
    shoot(room);
    run(room, DT);
    assert.deepStrictEqual(events('burn')[0], { t: 'burn', victim: 'u1', by: 'u2' });
    assert.ok(plane(room, 'u1').alive && (flags(room, 'u1') & 1));
    shoot(room, 'u3');
    run(room, DT);
    assert.strictEqual(plane(room, 'u1').alive, false);
    assert.deepStrictEqual(events('kill')[0], { t: 'kill', victim: 'u1', by: 'u3' });
  }]);

  tests.push(['foc: si crema 5 s cau, i el kill és per a qui el va encendre', async () => {
    const room = fireRoom();
    shoot(room);
    run(room, 4.8);
    assert.strictEqual(plane(room, 'u1').alive, true);
    run(room, 0.4);
    assert.strictEqual(plane(room, 'u1').alive, false);
    assert.deepStrictEqual(events('kill')[0], { t: 'kill', victim: 'u1', by: 'u2' });
    assert.ok(room.game.k.some(([k, v]) => k === 'u2' && v === 'u1'));
  }]);

  tests.push(['extintor: 2,5 s apagant (flag 16, 40% velocitat, sense disparar), extinguished i ja no crema', async () => {
    const room = fireRoom();
    room.players[0].extPressed = true;
    run(room, DT);
    assert.strictEqual(plane(room, 'u1').ext, 2, 'sense foc no gasta càrrega');
    shoot(room);
    run(room, 4);
    room.players[0].extPressed = true;
    input(room, 'u1', { fire: true });
    const x0 = plane(room, 'u1').x;
    room.game.bullets = [];
    run(room, 1);
    const p = plane(room, 'u1');
    assert.ok(flags(room, 'u1') & 16);
    assert.strictEqual(p.ext, 1);
    assert.ok(Math.abs(p.x - x0 - 16) < 1, `ha avançat ${p.x - x0}`);
    assert.strictEqual(room.game.bullets.filter((b) => b.owner === 'u1').length, 0);
    run(room, 1.6); // el foc s'atura mentre s'apaga: no cau tot i passar dels 5 s
    assert.ok(p.alive && p.burning === 0 && !(flags(room, 'u1') & 17));
    assert.deepStrictEqual(events('extinguished')[0], { t: 'extinguished', id: 'u1' });
    assert.strictEqual(game.snapshot(room).p.find((q) => q[0] === 'u1')[9], 1);
  }]);

  tests.push(['escut absorbeix un impacte (hit shield:true, sense foc)', async () => {
    const room = fireRoom();
    plane(room, 'u1').shield = true;
    assert.ok(flags(room, 'u1') & 2);
    shoot(room);
    run(room, DT);
    assert.deepStrictEqual(events('hit')[0], { t: 'hit', victim: 'u1', by: 'u2', shield: true });
    assert.ok(plane(room, 'u1').burning === 0 && !(flags(room, 'u1') & 2));
  }]);

  tests.push(['anells: un cada 12 s (màx. 3) i travessar-lo dona el power-up (pickup); turbo ×1,6', async () => {
    const room = fireRoom();
    room.game.terrain = FLAT;
    for (const p of room.game.planes) p.alive = p.id !== 'u3'; // només 2 vius volant en línia recta
    const keep = () => { place(room, 'u1', { x: 100, y: 60, z: 100, yaw: 0 }); place(room, 'u2', { x: 100, y: 60, z: 300, yaw: 0 }); };
    for (let s = 0; s < 4; s++) { keep(); run(room, 12.1); } // 4 x 12 s: el 4t anell no hi cap
    assert.strictEqual(room.game.rings.length, 3);
    const [id, , y, , type] = game.snapshot(room).r[0];
    assert.ok(typeof id === 'number' && y >= 25 && y <= 100 && ['escut', 'turbo', 'triple', 'extintor'].includes(type));
    const ring = room.game.rings[0];
    room.game.rings.forEach((r, i) => Object.assign(r, { x: 100 + 50 * i, y: 60, z: 100 + 100 * i })); // posicions conegudes
    ring.type = 'turbo';
    place(room, 'u1', { x: ring.x - 1, y: ring.y, z: ring.z, yaw: 0 });
    log.length = 0;
    run(room, DT);
    assert.deepStrictEqual(events('pickup')[0], { t: 'pickup', id: 'u1', type: 'turbo' });
    assert.strictEqual(room.game.rings.length, 2);
    assert.ok(flags(room, 'u1') & 4);
    const x0 = plane(room, 'u1').x;
    run(room, 1);
    assert.ok(Math.abs(plane(room, 'u1').x - x0 - 64) < 1.5, 'turbo ×1,6');
  }]);

  tests.push(['triple: 3 bales per tret', async () => {
    const room = fireRoom();
    plane(room, 'u1').triple = 8;
    input(room, 'u1', { fire: true });
    run(room, DT);
    assert.strictEqual(room.game.bullets.filter((b) => b.owner === 'u1').length, 3);
    assert.ok(flags(room, 'u1') & 8);
  }]);

  tests.push(['pont: passar-hi per sota dona un power-up, un sol cop per pont i ronda', async () => {
    const room = fireRoom();
    room.game.terrain = { ...FLAT, h: new Float32Array(64 * 64).fill(2), bridges: [{ x: 200, z: 100, angle: Math.PI / 2, len: 44, width: 8, y: 18 }] };
    place(room, 'u1', { x: 190, y: 8, z: 100, yaw: 0 });
    run(room, 0.5);
    assert.strictEqual(events('bridge').length, 1);
    assert.strictEqual(events('bridge')[0].id, 'u1');
    place(room, 'u1', { x: 190, y: 8, z: 100, yaw: 0 });
    run(room, 0.5);
    assert.strictEqual(events('bridge').length, 1);
    assert.ok(plane(room, 'u1').alive);
  }]);

  tests.push(['tempesta: z null abans de 60 s; després es tanca fins a 60 i fora s\'encén (burn by null)', async () => {
    const room = fireRoom();
    room.game.terrain = FLAT;
    assert.strictEqual(game.snapshot(room).z, null);
    room.game.playT = 59.9;
    place(room, 'u1', { x: 200, y: 60, z: 30, yaw: 0 }); // a 170 del centre
    run(room, DT * 6);
    const z = game.snapshot(room).z;
    assert.ok(z[0] === 200 && z[1] === 200 && z[2] > 280);
    assert.strictEqual(events('burn').length, 0);
    room.game.playT = 60 + (45 * (290 - 150)) / 230; // radi 150
    run(room, DT);
    assert.deepStrictEqual(events('burn')[0], { t: 'burn', victim: 'u1', by: null });
    room.game.playT = 200;
    run(room, DT);
    assert.strictEqual(game.snapshot(room).z[2], 60);
  }]);

  tests.push(['tempesta: cremar del tot sense culpable = crash tempesta', async () => {
    const room = fireRoom();
    place(room, 'u2', { x: 100, y: 60, z: 300, yaw: 0, burning: 0.01, burnBy: null, burnCause: 'tempesta' });
    run(room, DT);
    assert.ok(events('crash').some((e) => e.victim === 'u2' && e.cause === 'tempesta'));
  }]);

  // --- Onada 4: modes (funcions pures de modes.js) i biomes ---
  const MODES = require('../server/modes');
  const pRoom = (mode, n = 4) => ({ mode, players: Array.from({ length: n }, (_, i) => ({ id: `u${i + 1}`, score: 0 })) });
  const pl = (id, alive = true, o = {}) => ({ id, alive, x: 200, y: 60, z: 200, ...o });

  tests.push(['biomes: la llavor tria el bioma (cendra el més probable) i canvia el decor', async () => {
    const count = {};
    for (let s = 1; s <= 300; s++) count[TERRAIN.generate(s).biome] = (count[TERRAIN.generate(s).biome] || 0) + 1;
    assert.deepStrictEqual(Object.keys(count).sort(), ['cendra', 'desert', 'neu', 'ruines', 'volca']);
    assert.ok(Object.values(count).every((c) => c <= count.cendra), JSON.stringify(count));
    const decorOf = (b) => { for (let s = 1; ; s++) { const t = TERRAIN.generate(s); if (t.biome === b) return t.decor.map((d) => d[0]); } };
    const share = (b, type) => decorOf(b).filter((d) => d === type).length / decorOf(b).length;
    assert.ok(share('desert', 'carcassa') > share('desert', 'arbre'));
    assert.ok(share('volca', 'fum') > share('volca', 'arbre'));
  }]);

  tests.push(['modes: classica i caos acaben amb l\'últim viu; rei no té fi de ronda', async () => {
    assert.strictEqual(MODES.roundResult(pRoom('classica'), [pl('u1'), pl('u2')]), null);
    assert.deepStrictEqual(MODES.roundResult(pRoom('classica'), [pl('u1', false), pl('u2')]), { winner: 'u2', scorers: ['u2'] });
    assert.deepStrictEqual(MODES.roundResult(pRoom(undefined), [pl('u1', false), pl('u2', false)]), { winner: null, scorers: [] });
    assert.ok(MODES.get(pRoom('caos')).oneHit && MODES.get(pRoom('caos')).ringEvery === 4 && MODES.get(pRoom('caos')).ringMax === 6);
    assert.strictEqual(MODES.roundResult(pRoom('rei'), [pl('u1', false), pl('u2', false)]), null);
  }]);

  tests.push(['modes: equips A parells / B senars, sense foc amic, guanya l\'equip amb avions en l\'aire', async () => {
    const room = pRoom('equips');
    assert.deepStrictEqual(['u1', 'u2', 'u3', 'u4'].map((id) => MODES.team(room, id)), ['A', 'B', 'A', 'B']);
    assert.ok(MODES.friendly(room, 'u1', 'u3') && !MODES.friendly(room, 'u1', 'u2'));
    assert.ok(!MODES.friendly(pRoom('classica'), 'u1', 'u3'));
    assert.strictEqual(MODES.roundResult(room, [pl('u1'), pl('u2'), pl('u3', false), pl('u4')]), null);
    const r = MODES.roundResult(room, [pl('u1', false), pl('u2', false), pl('u3'), pl('u4', false)]);
    assert.deepStrictEqual(r, { winner: 'u3', team: 'A', scorers: ['u1', 'u3'] });
  }]);

  tests.push(['modes: rei suma 1 punt per segon només si hi ets sol, i la zona es mou cada 20 s', async () => {
    const room = pRoom('rei', 2);
    const g = { king: { x: 200, z: 200, t: 20 }, planes: [pl('u1', true, { y: 60 }), pl('u2', true, { x: 100 })] };
    let changed = 0;
    for (let i = 0; i < 60; i++) changed += MODES.kingTick(room, g, 1 / 30);
    assert.strictEqual(room.players[0].score, 2);
    assert.strictEqual(changed, 2);
    g.planes[1].x = 205; // ara n'hi ha dos: ningú no suma
    for (let i = 0; i < 60; i++) MODES.kingTick(room, g, 1 / 30);
    assert.strictEqual(room.players[0].score, 2);
    g.planes[1].y = 95; // per sobre del cilindre (40-90): ja no compta
    for (let i = 0; i < 31; i++) MODES.kingTick(room, g, 1 / 30);
    assert.strictEqual(room.players[0].score, 3);
    g.king.t = 0.01;
    MODES.kingTick(room, g, 1 / 30);
    assert.strictEqual(g.king.t, 20);
    const k = MODES.newKing();
    assert.ok(Math.abs(k.x - 200) <= 80 && Math.abs(k.z - 200) <= 80);
    assert.deepStrictEqual(MODES.kingState({ x: 150, z: 210, t: 5 }), [150, 65, 210, 30]);
  }]);


  // Modes connectats a game.js
  function modeRoom(mode, n) {
    const room = unitRoom(n);
    room.mode = mode;
    room.game.mode = MODES.get(room);
    if (!room.game.mode.rounds) room.game.king = MODES.newKing();
    room.game.playT = 3;
    log.length = 0;
    return room;
  }
  tests.push(['game amb modes: caos tomba amb un tret; equips sense foc amic i round:end amb team; rei reapareix i acaba a 30', async () => {
    let room = modeRoom('caos', 3);
    place(room, 'u1', { x: 100, y: 60, z: 100, yaw: 0 }); place(room, 'u2', { x: 100, y: 60, z: 300, yaw: 0 }); place(room, 'u3', { x: 100, y: 60, z: 200, yaw: 0 });
    shoot(room);
    run(room, DT);
    assert.strictEqual(plane(room, 'u1').alive, false);
    room = modeRoom('equips', 4);
    ['u1', 'u2', 'u3', 'u4'].forEach((id, i) => place(room, id, { x: 100, y: 60, z: 60 + 80 * i, yaw: 0 }));
    shoot(room, 'u3', 'u1'); // company: no fa mal
    run(room, DT);
    assert.ok(plane(room, 'u1').alive && plane(room, 'u1').burning === 0);
    plane(room, 'u2').alive = false; plane(room, 'u4').alive = false;
    run(room, DT);
    assert.deepStrictEqual(log.find(([ev]) => ev === 'round:end')[1], { winner: 'u1', scores: { u1: 1, u2: 0, u3: 1, u4: 0 }, team: 'A' });
    room = modeRoom('rei', 2);
    place(room, 'u1', { x: 100, y: 60, z: 100, yaw: 0 }); place(room, 'u2', { x: 100, y: 60, z: 300, yaw: 0 });
    plane(room, 'u2').alive = false; plane(room, 'u2').respawn = 3;
    run(room, 3.1);
    assert.strictEqual(room.state, 'playing');
    assert.ok(plane(room, 'u2').alive && (flags(room, 'u2') & 32));
    assert.ok(Array.isArray(game.snapshot(room).h) && game.snapshot(room).z === null);
    room.players[0].score = 29;
    const k = room.game.king;
    place(room, 'u1', { x: k.x - 20, y: 65, z: k.z, yaw: 0 }); // travessa la zona (radi 30) en 1 s place(room, 'u2', { x: 100, y: 60, z: 300, yaw: 0 });
    k.t = 99;
    run(room, 1.1);
    assert.strictEqual(room.state, 'game_over');
    assert.strictEqual(log.find(([ev]) => ev === 'game:end')[1].winner, 'u1');
  }]);

  return tests;
}

main()
  .catch((e) => { console.error('\nFALLA:', e.message); process.exitCode = 1; })
  .finally(() => { sockets.forEach((s) => s.close()); server?.kill(); });
