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
    s.emit('game:start', null);
    await sleep(200);
    const r = await join(code, 'Prova');
    assert.ok(r.ok, 'el servidor no respon després de payloads dolents');
    r.sock.disconnect();
  });

  console.log(`\nTot correcte: ${passed} proves`);
}

main()
  .catch((e) => { console.error('\nFALLA:', e.message); process.exitCode = 1; })
  .finally(() => { sockets.forEach((s) => s.close()); server?.kill(); });
