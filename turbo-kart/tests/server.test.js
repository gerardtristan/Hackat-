// Proves del servidor: mode pantalla (watch/espectadors), flux antic i rutes noves.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const PORT = 20000 + Math.floor(Math.random() * 20000);
const URL_WS = `ws://localhost:${PORT}`;
const BASE = `http://localhost:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let srv;

test.before(() => new Promise((resolve, reject) => {
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT } });
  srv.stdout.on('data', d => { if (String(d).includes('escuchando')) resolve(); });
  srv.on('exit', c => reject(new Error('server exit ' + c)));
}));
test.after(() => srv.kill());

// Client ws amb cua de missatges: wait(type, pred) treu el primer que coincideix
function client() {
  const ws = new WebSocket(URL_WS);
  const buf = [], waiters = [];
  ws.on('message', d => {
    const m = JSON.parse(d);
    const i = waiters.findIndex(w => w.f(m));
    if (i >= 0) waiters.splice(i, 1)[0].res(m); else buf.push(m);
  });
  const c = {
    ws, buf,
    open: new Promise(r => ws.on('open', r)),
    send: o => ws.send(JSON.stringify(o)),
    has: type => buf.some(m => m.type === type),
    wait(type, pred = () => true, ms = 3000) {
      const f = m => m.type === type && pred(m);
      const i = buf.findIndex(f);
      if (i >= 0) return Promise.resolve(buf.splice(i, 1)[0]);
      return new Promise((res, rej) => {
        const w = { f, res: m => { clearTimeout(t); res(m); } };
        const t = setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); rej(new Error('timeout ' + type)); }, ms);
        waiters.push(w);
      });
    },
    close: () => ws.close()
  };
  return c;
}
async function joined(code, name) {
  const c = client(); await c.open;
  c.send({ type: 'join', code, name });
  c.id = (await c.wait('joined')).id;
  return c;
}

test('pantalla: watch, jugadors, pista, cursa amb passed', { timeout: 20000 }, async () => {
  const scr = client(); await scr.open;
  scr.send({ type: 'watch' });
  const { code } = await scr.wait('watching');
  assert.match(code, /^[A-Z0-9]{4}$/);
  const l0 = await scr.wait('lobby');
  assert.deepStrictEqual([l0.players, l0.hostId], [[], null]);

  const a = await joined(code, 'Ana'), b = await joined(code, 'Biel');
  const l2 = await scr.wait('lobby', m => m.players.length === 2);
  assert.strictEqual(l2.hostId, a.id);

  scr.send({ type: 'setTrack', track: 2 });
  await scr.wait('lobby', m => m.track === 2);

  scr.send({ type: 'start' });
  await Promise.all([scr, a, b].map(c => c.wait('countdown')));
  await Promise.all([scr, a, b].map(c => c.wait('go', undefined, 6000)));

  // anti-trampes: +1 punt de control cada >350 ms; la pantalla veu passed creixent
  for (let n = 1; n <= 3; n++) {
    for (const p of [a, b]) p.send({ type: 'state', x: 0, y: 0, z: 0, rot: 0, passed: n, frac: 0 });
    await scr.wait('snap', m => m.players.length === 2 && m.players.every(p => p.passed === n));
    await sleep(450);
  }
  [scr, a, b].forEach(c => c.close());
});

test('pantalla: cursa sencera -> finish, results i tornar a la sala', { timeout: 60000 }, async () => {
  const scr = client(); await scr.open;
  scr.send({ type: 'watch' });
  const { code } = await scr.wait('watching');
  const a = await joined(code, 'Ana'), b = await joined(code, 'Biel');
  await scr.wait('lobby', m => m.players.length === 2);
  scr.send({ type: 'start' });
  await scr.wait('go', undefined, 6000);
  // 3 voltes x 20 punts de control + meta = 61; 450 ms entre punts per l'anti-trampes
  for (let n = 1; n <= 61; n++) {
    for (const p of [a, b]) p.send({ type: 'state', x: 0, y: 0, z: 0, rot: 0, passed: n, frac: 0 });
    await sleep(450);
  }
  await scr.wait('finish');
  const r = await scr.wait('results', undefined, 5000);
  assert.strictEqual(r.ranking.length, 2);
  assert.ok(r.ranking.every(p => p.time > 0));
  scr.send({ type: 'backToLobby' });
  await scr.wait('lobby', m => m.state === 'lobby');
  [scr, a, b].forEach(c => c.close());
});

test('pantalla: errors (1 jugador, codi inexistent) i sense create des d\'espectador', async () => {
  const scr = client(); await scr.open;
  scr.send({ type: 'watch' });
  const { code } = await scr.wait('watching');
  const a = await joined(code, 'Sol');
  scr.send({ type: 'start' });
  assert.match((await scr.wait('error')).msg, /2 jugadores/);

  scr.send({ type: 'create', name: 'X' });
  await sleep(200);
  assert.ok(!scr.has('joined'));

  const s2 = client(); await s2.open;
  s2.send({ type: 'watch', code: '0000' });
  assert.ok((await s2.wait('error')).msg);
  [scr, a, s2].forEach(c => c.close());
});

test('flux antic sense pantalla: create, join, start només de l\'amfitrió', async () => {
  const h = client(); await h.open;
  h.send({ type: 'create', name: 'Host' });
  const { code, id } = await h.wait('joined');
  const g = await joined(code, 'Guest');
  const l = await h.wait('lobby', m => m.players.length === 2);
  assert.strictEqual(l.hostId, id);

  g.send({ type: 'start' });
  await sleep(300);
  assert.ok(!g.has('countdown') && !h.has('countdown'));

  h.send({ type: 'start' });
  await Promise.all([h, g].map(c => c.wait('countdown')));
  [h, g].forEach(c => c.close());
});

test('l\'últim jugador marxa amb la pantalla: la sala continua', async () => {
  const scr = client(); await scr.open;
  scr.send({ type: 'watch' });
  const { code } = await scr.wait('watching');
  const a = await joined(code, 'Primer');
  await scr.wait('lobby', m => m.hostId === a.id);
  a.close();
  await scr.wait('lobby', m => m.players.length === 0 && m.hostId === null);
  const b = await joined(code, 'Segon');
  await scr.wait('lobby', m => m.hostId === b.id);
  [scr, b].forEach(c => c.close());
});

test('rutes: /play, /qr.svg, /health', async () => {
  let r = await fetch(`${BASE}/play?code=abcd`, { redirect: 'manual' });
  assert.strictEqual(r.status, 302);
  assert.strictEqual(r.headers.get('location'), '/?sala=ABCD');
  r = await fetch(`${BASE}/play`, { redirect: 'manual' });
  assert.strictEqual(r.headers.get('location'), '/');

  r = await fetch(`${BASE}/qr.svg?text=` + encodeURIComponent(`${BASE}/play?code=ABCD`));
  assert.strictEqual(r.status, 200);
  assert.match(r.headers.get('content-type'), /image\/svg\+xml/);
  assert.match(await r.text(), /<svg/);
  r = await fetch(`${BASE}/qr.svg?text=` + encodeURIComponent('https://example.com/'));
  assert.strictEqual(r.status, 400);

  r = await fetch(`${BASE}/health`);
  assert.strictEqual(await r.text(), 'ok');
});
