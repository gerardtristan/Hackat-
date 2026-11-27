// ============================================================
//  TURBO KART ONLINE — Servidor (backend)
//  - Sirve el frontend (carpeta /public) por HTTP
//  - Coordina a los jugadores por WebSocket en tiempo real
//  - Gestiona salas, cuenta atrás, vueltas, clasificación y resultados
// ============================================================
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
const LAPS = 3;            // vueltas por carrera (igual que en el cliente)
const CHECKPOINTS = 20;    // puntos de control por vuelta (igual que en el cliente)
const MAX_PLAYERS = 10;
const TRACK_COUNT = 5;
const TICK_MS = 50;        // 20 actualizaciones por segundo
const COUNTDOWN_MS = 4000;
const FINISH_GRACE_MS = 30000; // tras el primero en llegar, 30 s para el resto

const PUBLIC = path.join(__dirname, 'public');

// Munta el kart en una app Express i un servidor HTTP existents.
// base '/kart' dins de Tankada; '' quan s'executa sol (npm start a turbo-kart/).
function mount(app, server, base = '/kart') {
  // /kart -> /kart/ (sense la barra, les rutes relatives del joc fallarien)
  if (base) app.get(base, (req, res, next) => req.path === base ? res.redirect(302, base + '/' + req.originalUrl.slice(base.length)) : next());
  // Mode pantalla: rutes abans de l'estàtic (public/screen/ és una carpeta i redirigiria)
  app.get(base + '/screen', (_req, res) => res.sendFile(path.join(PUBLIC, 'screen.html')));
  app.get(base + '/play', (req, res) => {
    const code = String(req.query.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    res.redirect(302, base + '/' + (code ? '?sala=' + code : ''));
  });
  app.get(base + '/qr.svg', async (req, res) => {
    const text = String(req.query.text || '');
    let host = null;
    try { host = new URL(text).host; } catch {}
    // només QR cap a aquest mateix servidor
    if (!host || host !== req.headers.host) return res.status(400).send('bad url');
    res.type('image/svg+xml').send(await QRCode.toString(text, { type: 'svg', margin: 1 }));
  });
  app.get(base + '/health', (_req, res) => res.send('ok'));
  app.use(base || '/', express.static(PUBLIC));
  // Three.js des de node_modules, a l'arrel: l'importmap del joc fa servir /vendor/three
  // (three no exporta package.json: resolve('three') dóna build/three.cjs; pugem una carpeta)
  app.use('/vendor/three', express.static(path.join(path.dirname(require.resolve('three')), '..')));

  // WebSocket del kart: qualsevol upgrade que no sigui de Socket.IO (game.js connecta a l'arrel)
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (req.url.startsWith('/socket.io')) return;
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });
  wss.on('connection', onConnection);

  // Bucle del servidor: envía a cada sala el estado de todos los karts (20 Hz)
  setInterval(tick, TICK_MS);
  // Detecta conexiones muertas (móviles que pierden cobertura, etc.)
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);
}

/** @type {Map<string, any>} */
const rooms = new Map();

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do {
    c = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(c));
  return c;
}

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcast(room, obj) {
  const s = JSON.stringify(obj);
  for (const p of room.players.values()) if (p.ws.readyState === 1) p.ws.send(s);
  for (const w of room.spectators) if (w.readyState === 1) w.send(s);
}

function dropRoom(room) {
  clearTimeout(room.goTimer);
  clearTimeout(room.firstFinishTimer);
  rooms.delete(room.code);
}

function publicPlayers(room) {
  return [...room.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, slot: p.slot, model: p.model, char: p.char }));
}

function lobbyInfo(room) {
  return { type: 'lobby', code: room.code, hostId: room.hostId, state: room.state, track: room.track, players: publicPlayers(room) };
}

function ranking(room) {
  return [...room.players.values()].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return (b.passed + b.frac) - (a.passed + a.frac);
  });
}

function startRace(room) {
  room.state = 'countdown';
  room.firstFinishTimer && clearTimeout(room.firstFinishTimer);
  room.firstFinishTimer = null;
  for (const p of room.players.values()) {
    Object.assign(p, { passed: 0, frac: 0, finished: false, finishTime: null, hasState: false });
  }
  broadcast(room, { type: 'countdown', ms: COUNTDOWN_MS, track: room.track, players: publicPlayers(room) });
  room.goTimer = setTimeout(() => {
    if (!rooms.has(room.code) || room.state !== 'countdown') return;
    room.state = 'racing';
    room.startAt = Date.now();
    broadcast(room, { type: 'go' });
  }, COUNTDOWN_MS);
}

function endRace(room) {
  if (room.state !== 'racing') return;
  room.state = 'results';
  clearTimeout(room.firstFinishTimer);
  room.firstFinishTimer = null;
  broadcast(room, {
    type: 'results',
    ranking: ranking(room).map(p => ({ id: p.id, name: p.name, color: p.color, time: p.finished ? p.finishTime : null }))
  });
}

function checkEnd(room) {
  const all = [...room.players.values()];
  if (all.length && all.every(p => p.finished)) return endRace(room);
  if (!room.firstFinishTimer && all.some(p => p.finished)) {
    room.firstFinishTimer = setTimeout(() => endRace(room), FINISH_GRACE_MS);
  }
}

const num = (v, min, max, def = 0) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);

function onConnection(ws) {
  const id = crypto.randomBytes(4).toString('hex');
  let room = null;
  let player = null;
  let watchRoom = null; // sala que mira aquesta connexió si és una pantalla (espectador)
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  send(ws, { type: 'hello', id });
  // Sala que pot controlar aquesta connexió: la que mira (pantalla) o la seva si és l'amfitrió
  const ctrl = () => watchRoom || (room && room.hostId === id ? room : null);

  ws.on('message', raw => {
    if (raw.length > 2000) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {
      case 'watch': {
        if (room || watchRoom) return;
        if (msg.code) {
          watchRoom = rooms.get(String(msg.code).toUpperCase().trim());
          if (!watchRoom) return send(ws, { type: 'error', msg: 'No existe ninguna sala con ese código.' });
        } else {
          watchRoom = { code: makeCode(), players: new Map(), hostId: null, state: 'lobby', track: 0, spectators: new Set() };
          rooms.set(watchRoom.code, watchRoom);
        }
        watchRoom.spectators.add(ws);
        send(ws, { type: 'watching', code: watchRoom.code });
        send(ws, lobbyInfo(watchRoom));
        break;
      }

      case 'create':
      case 'join': {
        if (room || watchRoom) return;
        const name = String(msg.name || '').replace(/[<>&"']/g, '').trim().slice(0, 14) || 'Piloto';
        const color = /^#[0-9a-f]{6}$/i.test(msg.color) ? msg.color : '#e53935';
        const model = Math.min(3, Math.max(0, msg.model | 0));
        const char = Math.min(5, Math.max(0, msg.char | 0));
        let target;
        if (msg.type === 'create') {
          target = { code: makeCode(), players: new Map(), hostId: null, state: 'lobby', track: 0, spectators: new Set() };
          rooms.set(target.code, target);
        } else {
          target = rooms.get(String(msg.code || '').toUpperCase().trim());
          if (!target) return send(ws, { type: 'error', msg: 'No existe ninguna sala con ese código.' });
          if (target.players.size >= MAX_PLAYERS) return send(ws, { type: 'error', msg: 'La sala está llena (máx. 10).' });
          if (target.state !== 'lobby') return send(ws, { type: 'error', msg: 'Hay una carrera en curso. Espera a que termine.' });
        }
        const used = new Set([...target.players.values()].map(p => p.slot));
        let slot = 0;
        while (used.has(slot)) slot++;
        room = target;
        player = {
          id, ws, name, color, slot, model, char, falling: 0, air: 0, glide: 0, trick: 0, vy: 0, held: '',
          x: 0, y: 0, z: 0, rot: 0, speed: 0, steer: 0, drift: 0, boost: 0, spin: 0, shield: 0,
          passed: 0, frac: 0, finished: false, finishTime: null, hasState: false
        };
        room.players.set(id, player);
        if (!room.hostId) room.hostId = id;
        send(ws, { type: 'joined', code: room.code, id });
        broadcast(room, lobbyInfo(room));
        break;
      }

      case 'start': {
        const r = ctrl();
        if (!r || r.state !== 'lobby') return;
        if (r.players.size < 2) return send(ws, { type: 'error', msg: 'Se necesitan al menos 2 jugadores para empezar.' });
        startRace(r);
        break;
      }

      case 'state': {
        if (!room || !player || (room.state !== 'racing' && room.state !== 'countdown' && room.state !== 'results')) return;
        player.x = num(msg.x, -400, 400);
        player.z = num(msg.z, -400, 400);
        player.y = num(msg.y, -60, 60);
        player.falling = msg.falling ? 1 : 0;
        player.vy = num(msg.vy, -40, 40);
        player.air = msg.air ? 1 : 0; player.glide = msg.glide ? 1 : 0; player.trick = msg.trick ? 1 : 0;
        player.held = ['turbo', 'missile', 'ball', 'oil', 'shield'].includes(msg.held) ? msg.held : '';
        player.rot = num(msg.rot, -1e6, 1e6);
        player.speed = num(msg.speed, -30, 80);
        player.steer = num(msg.steer, -1, 1);
        player.drift = Math.sign(num(msg.drift, -1, 1));
        player.boost = msg.boost ? 1 : 0;
        player.spin = msg.spin ? 1 : 0;
        player.shield = msg.shield ? 1 : 0;
        player.hasState = true;
        if (room.state === 'racing' && !player.finished) {
          // Anti-trampas básico: solo se acepta avanzar de punto de control en punto de control
          const np = msg.passed | 0;
          // ...y nunca más rápido de lo que permite la velocidad máxima del kart
          const now = Date.now();
          if (np === player.passed + 1 && now - (player.lastCpAt || 0) > 350) { player.passed = np; player.lastCpAt = now; }
          player.frac = num(msg.frac, 0, 1);
          if (player.passed >= LAPS * CHECKPOINTS + 1) {
            player.finished = true;
            player.finishTime = Date.now() - room.startAt;
            broadcast(room, { type: 'finish', id, name: player.name, time: player.finishTime });
            checkEnd(room);
          }
        }
        break;
      }

      case 'setTrack': {
        const r = ctrl();
        if (!r || r.state !== 'lobby') return;
        const t = msg.track | 0;
        if (t < 0 || t >= TRACK_COUNT) return;
        r.track = t;
        broadcast(r, lobbyInfo(r));
        break;
      }

      // Objetos (misiles, bolas, aceite, cajas e impactos): el servidor los
      // reenvía al resto de jugadores de la sala para que todos los vean.
      case 'fx': {
        if (!room || room.state !== 'racing') return;
        const ev = String(msg.ev);
        if (!['missile', 'ball', 'oil', 'hit', 'box'].includes(ev)) return;
        const out = { type: 'fx', ev, from: id };
        for (const k of ['id', 'owner', 'target', 'victim']) if (msg[k] != null) out[k] = String(msg[k]).slice(0, 40);
        for (const k of ['x', 'z', 'rot']) if (msg[k] != null) out[k] = num(msg[k], -1e6, 1e6);
        for (const k of ['idx', 'i']) if (msg[k] != null) out[k] = msg[k] | 0;
        const s = JSON.stringify(out);
        for (const p of room.players.values()) if (p.id !== id && p.ws.readyState === 1) p.ws.send(s);
        for (const w of room.spectators) if (w.readyState === 1) w.send(s);
        break;
      }

      case 'backToLobby': {
        const r = ctrl();
        if (!r || r.state !== 'results') return;
        r.state = 'lobby';
        broadcast(r, lobbyInfo(r));
        break;
      }

      case 'ping':
        send(ws, { type: 'pong', t: msg.t });
        break;
    }
  });

  ws.on('close', () => {
    if (watchRoom) {
      watchRoom.spectators.delete(ws);
      if (!watchRoom.players.size && !watchRoom.spectators.size) dropRoom(watchRoom);
      return;
    }
    if (!room) return;
    room.players.delete(id);
    if (room.players.size === 0) {
      if (!room.spectators.size) return dropRoom(room);
      // Queda la pantalla: la sala torna a la sala d'espera i el següent que entri serà l'amfitrió
      clearTimeout(room.goTimer);
      clearTimeout(room.firstFinishTimer);
      room.firstFinishTimer = null;
      room.hostId = null;
      room.state = 'lobby';
      broadcast(room, { type: 'left', id, name: player ? player.name : '' });
      broadcast(room, lobbyInfo(room));
      return;
    }
    if (room.hostId === id) room.hostId = room.players.keys().next().value;
    broadcast(room, { type: 'left', id, name: player ? player.name : '' });
    if (room.state === 'racing') checkEnd(room);
    broadcast(room, lobbyInfo(room));
  });
}

function tick() {
  for (const room of rooms.values()) {
    if (room.state === 'lobby') continue;
    const order = ranking(room);
    broadcast(room, {
      type: 'snap',
      players: order.filter(p => p.hasState).map(p => ({
        id: p.id, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), rot: +p.rot.toFixed(3),
        speed: +p.speed.toFixed(1), steer: +p.steer.toFixed(2), drift: p.drift, boost: p.boost, spin: p.spin, shield: p.shield, vy: p.vy, air: p.air, glide: p.glide, trick: p.trick, held: p.held, falling: p.falling,
        finished: p.finished, passed: p.passed
      })),
      ranking: order.map(p => p.id)
    });
  }
}

// Executat directament: servidor propi, tot a l'arrel
if (require.main === module) {
  const app = express();
  const server = http.createServer(app);
  mount(app, server, '');
  server.listen(PORT, () => console.log(`Turbo Kart escuchando en http://localhost:${PORT}`));
}

module.exports = { mount };
