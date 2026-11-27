// Prova de càrrega: 1 pantalla + N bots que juguen, amb validador del protocol de CLAUDE.md
// Ús: node tests/bots.js [segons=40] [bots=8]      Contra Render: URL=https://... node tests/bots.js
// Socket.IO al namespace /ales (servidor compartit amb Tankada); NS= el canvia (NS='' = namespace arrel)
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { io } = require('socket.io-client');

const SECS = Number(process.argv[2]) || 40;
const N = Math.max(2, Math.min(8, Number(process.argv[3]) || 8));
const PORT = 3800 + Math.floor(Math.random() * 500);
const URL = (process.env.URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const NS = process.env.NS ?? '/ales';

const errors = []; // errors de protocol (fan fallar)
const serverErr = []; // línies a stderr del servidor (fan fallar)
const unknown = new Set(); // esdeveniments amb nom desconegut
const m = { states: 0, bytes: 0, rounds: 0, games: 0, kill: 0, crash: 0, events: {}, firstState: 0, lastState: 0, pause: 0, maxGap: 0, gaps: [], maxInputsPerSec: 0 };
const sockets = [];
let server;

const err = (msg, data) => { if (errors.length < 50) errors.push(`${msg}  ${JSON.stringify(data)?.slice(0, 200)}`); };
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const dec = (v, n) => fin(v) && Math.abs(v * 10 ** n - Math.round(v * 10 ** n)) < 1e-6; // com a molt n decimals
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const idOrNull = (v) => v === null || typeof v === 'string';
const sameKeys = (o, keys) => Object.keys(o).sort().join() === [...keys].sort().join();

// --- Validadors del protocol ---
const STATES = ['lobby', 'countdown', 'playing', 'round_end', 'game_over'];
const RINGS = ['escut', 'turbo', 'triple', 'extintor'];
const CAUSES = ['terra', 'pont', 'avio', 'foc', 'tempesta', 'desconnexio'];
const EVENTS = {
  hit: (e) => typeof e.victim === 'string' && idOrNull(e.by) && typeof e.shield === 'boolean',
  burn: (e) => typeof e.victim === 'string' && idOrNull(e.by),
  extinguished: (e) => typeof e.id === 'string',
  kill: (e) => typeof e.victim === 'string' && idOrNull(e.by),
  crash: (e) => typeof e.victim === 'string' && CAUSES.includes(e.cause),
  pickup: (e) => typeof e.id === 'string' && RINGS.includes(e.type),
  bridge: (e) => typeof e.id === 'string' && RINGS.includes(e.type),
};

function checkState(d) {
  if (!isObj(d)) return err('state no és objecte', d);
  const { sc, ...rest } = d; // sc és opcional
  const { h, ...base } = rest; // h: zona del mode rei, opcional
  if (!sameKeys(base, ['t', 's', 'p', 'b', 'r', 'z', 'k'])) err('state: claus incorrectes', Object.keys(d));
  if (h !== undefined && !(h === null || (Array.isArray(h) && h.length === 4 && h.every(fin)))) err('state.h invàlid', h);
  if (!fin(d.t)) err('state.t no és número', d.t);
  if (!STATES.includes(d.s)) err('state.s invàlid', d.s);
  if (!Array.isArray(d.p)) return err('state.p no és array', d.p);
  for (const p of d.p) {
    if (!Array.isArray(p) || p.length !== 10) { err('state.p[i] no té 10 elements', p); continue; }
    const [id, x, y, z, yaw, pitch, roll, alive, flags, ext] = p;
    if (typeof id !== 'string') err('p.id no és string', p);
    if (![x, y, z].every((v) => dec(v, 1))) err('p: x,y,z no finits o amb més d\'1 decimal', p);
    if (!(x >= 0 && x <= 400 && z >= 0 && z <= 400)) err('p: x o z fora de 0..400', p);
    if (!(y <= 125 && y >= -10)) err('p: y fora de -10..125', p);
    if (![yaw, pitch, roll].every((v) => dec(v, 2))) err('p: angles no finits o amb més de 2 decimals', p);
    if (![0, 1, true, false].includes(alive)) err('p.alive invàlid', p);
    if (!Number.isInteger(flags) || flags < 0 || flags > 63) err('p.flags invàlid', p);
    if (!Number.isInteger(ext) || ext < 0) err('p.ext invàlid', p);
  }
  if (!Array.isArray(d.b) || !d.b.every((b) => Array.isArray(b) && b.length === 3 && b.every((v) => dec(v, 1)))) err('state.b invàlid', d.b);
  if (!Array.isArray(d.r) || !d.r.every((r) => Array.isArray(r) && r.length === 5 && (typeof r[0] === 'string' || fin(r[0]))
    && r.slice(1, 4).every(fin) && RINGS.includes(r[4]))) err('state.r invàlid', d.r);
  if (!(d.z === null || (Array.isArray(d.z) && d.z.length === 3 && d.z.every(fin)))) err('state.z invàlid', d.z);
  if (!Array.isArray(d.k) || !d.k.every((k) => Array.isArray(k) && k.length === 2 && idOrNull(k[0]) && typeof k[1] === 'string')) err('state.k invàlid', d.k);
  if ('sc' in d && !(isObj(d.sc) && Object.values(d.sc).every(Number.isInteger))) err('state.sc invàlid', d.sc);
}

function checkMap(d) {
  if (!isObj(d)) return err('map no és objecte', d);
  const need = ['seed', 'biome', 'size', 'res', 'bridges', 'rings'];
  if (!sameKeys(d, need)) err('map: claus diferents del contracte', Object.keys(d));
  if (!fin(d.seed) || typeof d.biome !== 'string' || d.size !== 400 || d.res !== 64) err('map: seed/biome/size/res invàlids', { ...d, bridges: undefined });
  if (!Array.isArray(d.bridges) || !d.bridges.every((b) => isObj(b) && ['x', 'z', 'angle', 'len', 'width', 'y'].every((k) => fin(b[k])))) err('map.bridges invàlid', d.bridges);
  if (!Array.isArray(d.rings)) err('map.rings no és array', d.rings);
}

function checkLobby(d) {
  if (!isObj(d) || !sameKeys(d, ['players', 'mode']) || typeof d.mode !== 'string' || !Array.isArray(d.players)) return err('lobby invàlid', d);
  for (const p of d.players) if (!isObj(p) || !sameKeys(p, ['id', 'name', 'color', 'score', 'connected'])) err('lobby.players[i] invàlid', p);
}

function checkEnd(name, d) {
  const { team, ...e } = isObj(d) ? d : {}; // team: només en mode equips
  if (!isObj(d) || !sameKeys(e, ['winner', 'scores']) || !idOrNull(d.winner) || !isObj(d.scores) || ![undefined, null, 'A', 'B'].includes(team)) err(`${name} invàlid`, d);
}

function checkEvent(d) {
  if (!isObj(d) || !EVENTS[d.t]) return err('event amb t desconegut', d);
  if (!EVENTS[d.t](d)) err(`event ${d.t} amb camps incorrectes`, d);
  m.events[d.t] = (m.events[d.t] || 0) + 1;
  if (d.t === 'kill') m.kill++;
  if (d.t === 'crash') { m.crash++; m.events['crash:' + d.cause] = (m.events['crash:' + d.cause] || 0) + 1; }
}

// Estàtic: els clients només fan servir rutes amb el prefix /ales (o /socket.io/) i io('/ales')
function checkClientPaths() {
  for (const dir of ['screen', 'play']) {
    const d = path.join(__dirname, '..', 'public', dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter((f) => /\.(html|js)$/.test(f))) {
      fs.readFileSync(path.join(d, f), 'utf8').split('\n').forEach((line, i) => {
        const where = `public/${dir}/${f}:${i + 1}`;
        for (const [, p] of line.matchAll(/["'`](\/[a-z][^"'`\s]*)/gi)) {
          if (!/^\/(ales\b|socket\.io\/)/.test(p)) err(`ruta sense prefix /ales a ${where}`, p);
        }
        if (/\bio\s*\(/.test(line) && !/\bio\s*\(\s*["'`]\/ales/.test(line)) err(`io() sense '/ales' a ${where}`, line.trim());
      });
    }
  }
}

const KNOWN = ['room:created', 'lobby', 'map', 'state', 'event', 'round:end', 'game:end', 'join:ok', 'join:error'];

// --- Connexió ---
function connect() {
  const s = io(URL + NS, { transports: ['websocket'], forceNew: true, reconnection: false, timeout: 60000 });
  sockets.push(s);
  s.onAny((ev) => { if (!KNOWN.includes(ev)) unknown.add(ev); });
  return s;
}
const once = (s, ev, ms = 60000) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error(`temps esgotat esperant ${ev}`)), ms);
  s.once(ev, (d) => { clearTimeout(t); res(d); });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v) => Math.max(-1, Math.min(1, v));

// Uneix un bot (o el torna a unir amb el mateix nom) i li posa el pilot automàtic
async function joinBot(bot, code) {
  for (let i = 0; i < 5; i++) {
    const s = connect();
    const r = Promise.race([once(s, 'join:ok').then((ok) => ({ ok })), once(s, 'join:error').then((e) => ({ e }))]);
    s.emit('player:join', { code, name: bot.name });
    const res = await r;
    if (res.ok) {
      if (typeof res.ok.id !== 'string' || typeof res.ok.color !== 'string' || typeof res.ok.waiting !== 'boolean') err('join:ok invàlid', res.ok);
      bot.sock = s;
      s.on('state', (d) => (bot.state = d));
      return res.ok;
    }
    s.close();
    if (res.e.reason !== 'name_taken') throw new Error(`join de ${bot.name}: ${res.e.reason}`);
    await sleep(300); // el servidor encara no ha vist la desconnexió
  }
  throw new Error(`join de ${bot.name}: name_taken persistent`);
}

// Pilot: gira cap a l'enemic més proper amb soroll, puja si és baix, dispara sovint
function botInput(bot) {
  const st = bot.state;
  const me = st?.p?.find((p) => p[0] === bot.id);
  let yaw = Math.random() * 2 - 1, pitch = Math.random() - 0.4;
  if (me) {
    const [, x, y, z, a] = me;
    let best = null, bd = Infinity;
    for (const p of st.p) {
      if (p[0] === bot.id || !p[7]) continue;
      const d = Math.hypot(p[1] - x, p[3] - z);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) {
      let diff = Math.atan2(best[3] - z, best[1] - x) - a;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      yaw = clamp(diff * 2 + (Math.random() - 0.5) * 0.6);
      pitch = clamp((best[2] - y) / 30);
    }
    if (y < 45) pitch = 0.8; // massa baix: amunt
    if (y > 110) pitch = -0.5;
  }
  return { yaw: Math.round(yaw * 100) / 100, pitch: Math.round(pitch * 100) / 100, fire: Math.random() < 0.7, ext: Math.random() < 0.02 };
}

// Envia com a molt cada 50 ms i només si canvia >5% o canvia un botó (com el mòbil)
function tickBot(bot, now) {
  if (!bot.sock?.connected || now - bot.lastSend < 50) return;
  const inp = botInput(bot), last = bot.last;
  const changed = !last || Math.abs(inp.yaw - last.yaw) > 0.1 || Math.abs(inp.pitch - last.pitch) > 0.1 || inp.fire !== last.fire || inp.ext !== last.ext;
  if (!changed) return;
  bot.sock.emit('input', inp);
  bot.last = inp; bot.lastSend = now;
  const sec = Math.floor(now / 1000);
  if (sec !== bot.sec) { bot.sec = sec; bot.count = 0; }
  m.maxInputsPerSec = Math.max(m.maxInputsPerSec, ++bot.count);
}

function startServer() {
  return new Promise((resolve, reject) => {
    server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], { env: { ...process.env, PORT: String(PORT) } });
    const timer = setTimeout(() => reject(new Error('el servidor no arrenca')), 20000);
    server.stdout.on('data', (d) => { if (String(d).includes('Ales de Cendra')) { clearTimeout(timer); resolve(); } });
    server.stderr.on('data', (d) => { serverErr.push(String(d).trim()); process.stderr.write(d); });
    server.on('exit', (c) => { if (c) serverErr.push(`servidor sortit amb codi ${c}`); });
  });
}

async function main() {
  checkClientPaths();
  if (!process.env.URL) await startServer();
  console.log(`Servidor a ${URL}${NS} · ${N} bots · ${SECS} s`);

  // Pantalla: crea la sala, valida tot el que arriba a la sala i reinicia quan acaba la partida
  const screen = connect();
  const created = once(screen, 'room:created');
  screen.emit('screen:create', {});
  const { code } = await created;
  if (!/^[A-HJ-NP-Z]{4}$/.test(code)) err('room:created codi invàlid', code);
  screen.on('lobby', checkLobby);
  screen.on('map', checkMap);
  screen.on('event', checkEvent);
  screen.on('round:end', (d) => { checkEnd('round:end', d); m.rounds++; });
  screen.on('game:end', (d) => { checkEnd('game:end', d); m.games++; setTimeout(() => screen.emit('game:restart', {}), 1500); });
  screen.on('state', (d) => {
    checkState(d);
    const now = Date.now();
    if (!m.states) m.firstState = now;
    const gap = m.states ? now - m.lastState : 0;
    m.maxGap = Math.max(m.maxGap, gap);
    if (gap > 500) m.pause += gap; // sala tornada al lobby: sense bucle, no compta
    if (m.gaps.length < 20000) m.gaps.push(gap);
    m.lastState = now; m.states++;
    m.bytes += Buffer.byteLength(JSON.stringify(d));
  });

  const bots = [];
  for (let i = 0; i < N; i++) {
    const bot = { name: `Bot${i + 1}`, lastSend: 0, sec: 0, count: 0 };
    const ok = await joinBot(bot, code);
    Object.assign(bot, { id: ok.id, color: ok.color });
    bots.push(bot);
  }
  if (new Set(bots.map((b) => b.color)).size !== N) err('colors repetits', bots.map((b) => b.color));

  screen.emit('game:start', { mode: 'classica' });
  const loop = setInterval(() => { const now = Date.now(); bots.forEach((b) => tickBot(b, now)); }, 25);

  // Reconnexió a mitja partida: mateix nom => mateix id i color
  await sleep(SECS * 500);
  const b0 = bots[0];
  b0.sock.disconnect();
  await sleep(500);
  const again = await joinBot(b0, code);
  const reconOk = again.id === b0.id && again.color === b0.color;
  if (!reconOk) err('reconnexió no conserva id/color', { abans: [b0.id, b0.color], ara: again });
  await sleep(SECS * 500);
  clearInterval(loop);

  // --- Informe ---
  const secs = (m.lastState - m.firstState - m.pause) / 1000 || 1;
  const g = m.gaps.slice(1).sort((a, b) => a - b), pct = (q) => g[Math.floor(q * (g.length - 1))] ?? 0;
  const sps = m.states / secs;
  if (!m.states) err('no ha arribat cap state', null);
  else if (sps < 25 || sps > 35) err(`states per segon fora de 25..35: ${sps.toFixed(1)}`, null);
  if (m.maxInputsPerSec > 20) err(`els bots han enviat ${m.maxInputsPerSec} input/s (>20)`, null);
  for (const u of unknown) err('esdeveniment desconegut', u);

  console.log(`states/s: ${sps.toFixed(1)} (interval mitjana ${pct(0.5)} ms, p95 ${pct(0.95)} ms, màx ${m.maxGap} ms, pauses ${m.pause} ms) · mida mitjana state: ${Math.round(m.bytes / (m.states || 1))} B · states: ${m.states}`);
  console.log(`rondes: ${m.rounds} · partides acabades: ${m.games} · kills: ${m.kill} · crashes: ${m.crash}`);
  console.log(`events: ${JSON.stringify(m.events)} · màx input/s per bot: ${m.maxInputsPerSec}`);
  console.log(`reconnexió: ${reconOk ? 'ok' : 'FALLA'} · esdeveniments desconeguts: ${[...unknown].join(', ') || 'cap'}`);
  console.log(`errors stderr servidor: ${serverErr.length} · errors de protocol: ${errors.length}`);
  errors.forEach((e) => console.log('  PROTOCOL', e));
  serverErr.slice(0, 10).forEach((e) => console.log('  STDERR', e.slice(0, 300)));
  if (errors.length || serverErr.length) process.exitCode = 1;
  console.log(process.exitCode ? 'FALLA' : 'OK');
}

main()
  .catch((e) => { console.error('\nFALLA:', e.message); process.exitCode = 1; })
  .finally(() => { sockets.forEach((s) => s.close()); server?.kill(); setTimeout(() => process.exit(), 200); });
