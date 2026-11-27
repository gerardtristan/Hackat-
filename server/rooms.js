// Sales en memòria: creació, entrada, reconnexió, espera i pont cap a game.js
const { toMessage } = require('./map');
const MODES = require('./modes');
const COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#ffe119', '#f58231', '#911eb4', '#42d4f4', '#f032e6'];
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sense I ni O
const MAX_PLAYERS = 8;
const DELETE_MS = 60 * 1000;

// code -> {code, screenId, players:[], state:"lobby"|..., deleteTimer}
const rooms = new Map();

// game.js arriba a l'onada 2. Interfície esperada:
//   start(io, room)  arrenca el bucle de 30 Hz (room.state deixa de ser "lobby")
//   stop(room)       atura el bucle
//   playerLeft(io, room, player)  mata el tanc si hi ha ronda en marxa
let game = null;
try { game = require('./game'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }

const obj = (d) => (d && typeof d === 'object' ? d : {});
const str = (v) => (typeof v === 'string' ? v.trim() : '');
// Número entre -1 i 1; qualsevol altra cosa és 0
const axis = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
// Mode vàlid o "classica"
const modeOf = (m) => (typeof m === 'string' && Object.hasOwn(MODES, m) ? m : 'classica');
const isTeams = (room) => MODES[modeOf(room.mode)].teams;
// Equip amb menys jugadors connectats (sense comptar-ne un)
function smallestTeam(room, except) {
  const n = (tm) => room.players.filter((p) => p !== except && p.connected && p.team === tm).length;
  return n('blau') < n('groc') ? 'blau' : 'groc';
}
// Equips equilibrats entre els connectats (fora d'Equips, team null); els desconnectats en tindran en tornar
function balanceTeams(room) {
  let i = 0;
  for (const p of room.players) p.team = isTeams(room) && p.connected ? (i++ % 2 ? 'blau' : 'groc') : null;
}

function newCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 4; i++) code += LETTERS[Math.floor(Math.random() * LETTERS.length)];
  } while (rooms.has(code));
  return code;
}

function emitLobby(io, room) {
  const players = room.players.map(({ id, name, color, score, connected, team }) => ({ id, name, color, score, connected, team: team ?? null }));
  const msg = { players, mode: modeOf(room.mode) };
  if (isTeams(room)) msg.teams = room.teamScore || { groc: 0, blau: 0 };
  io.to(room.code).emit('lobby', msg);
}

function deleteRoom(room) {
  clearTimeout(room.deleteTimer);
  game?.stop?.(room);
  rooms.delete(room.code);
}

function startGame(io, room) {
  if (!game?.start) return console.log(`[${room.code}] game.js encara no existeix`);
  game.start(io, room);
}

function attach(io) {
  io.on('connection', (socket) => {
    // Sala de la pantalla d'aquest socket, si n'és la pantalla
    const myScreenRoom = () => {
      const room = rooms.get(socket.data.code);
      return room && room.screenId === socket.id ? room : null;
    };
    // Jugador d'aquest socket, si n'és un
    const myPlayer = () => {
      const room = rooms.get(socket.data.code);
      const player = room?.players.find((p) => p.socketId === socket.id);
      return player ? { room, player } : null;
    };
    // Aquest socket deixa de ser jugador: queda desconnectat però conserva color i punts
    const leavePlayer = () => {
      const me = myPlayer();
      if (!me) return;
      me.player.connected = false;
      me.player.input = { turn: 0, move: 0, fire: false, ext: false };
      if (me.room.state !== 'lobby') game?.playerLeft?.(io, me.room, me.player); // mata el tanc
      socket.leave(me.room.code);
      emitLobby(io, me.room);
    };

    socket.on('screen:create', () => {
      // Segon screen:create del mateix socket: la sala anterior s'esborra (i el seu bucle)
      const old = myScreenRoom();
      if (old) { socket.leave(old.code); deleteRoom(old); }
      leavePlayer();
      const room = { code: newCode(), screenId: socket.id, players: [], state: 'lobby', deleteTimer: null, mode: 'classica', teamScore: { groc: 0, blau: 0 } };
      rooms.set(room.code, room);
      socket.data.code = room.code;
      socket.join(room.code);
      socket.emit('room:created', { code: room.code });
      emitLobby(io, room);
    });

    socket.on('player:join', (data) => {
      if (myScreenRoom()) return; // la pantalla no pot ser jugador
      const d = obj(data);
      const room = rooms.get(str(d.code).toUpperCase());
      if (!room) return socket.emit('join:error', { reason: 'no_room' });

      const name = str(d.name).slice(0, 12) || `Jugador ${room.players.length + 1}`;
      const same = room.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
      // Si el socket antic ja no hi és (reconnexió ràpida abans de detectar-ne la caiguda), es tracta com a reconnexió
      const oldAlive = io.sockets.sockets.get(same?.socketId)?.connected;
      if (same?.connected && same.socketId !== socket.id && oldAlive) return socket.emit('join:error', { reason: 'name_taken' });

      let player = same;
      if (!player) {
        if (room.players.length >= MAX_PLAYERS) return socket.emit('join:error', { reason: 'full' });
        const n = room.players.length;
        player = { id: `p${n + 1}`, name, color: COLORS[n], score: 0, team: null, input: { turn: 0, move: 0, fire: false, ext: false } };
        room.players.push(player);
      }
      // Si aquest socket ja era un altre jugador (o d'una altra sala), aquell queda desconnectat
      if (myPlayer()?.player !== player) leavePlayer();
      // Jugador nou o reconnexió: conserva id, color i punts
      player.socketId = socket.id;
      player.connected = true;
      // Espera la propera ronda si no té el tanc viu (una reconnexió ràpida el pot tenir encara viu)
      player.waiting = room.state !== 'lobby' && !room.game?.tanks.some((t) => t.id === player.id && t.alive);
      player.input = { turn: 0, move: 0, fire: false, ext: false };
      // Equips: qui entra (o torna sense equip) va al més petit
      if (isTeams(room) && !player.team) player.team = smallestTeam(room, player);

      socket.data.code = room.code;
      socket.join(room.code);
      socket.emit('join:ok', { id: player.id, color: player.color, waiting: player.waiting });
      // Mapa de la ronda en curs: qui entra o es reconnecta a mitja partida no té les parets actuals
      if (room.game?.map) socket.emit('map', toMessage(room.game.map));
      emitLobby(io, room);
    });

    socket.on('input', (data) => {
      const me = myPlayer();
      if (!me) return;
      const d = obj(data);
      me.player.input = { turn: axis(d.turn), move: axis(d.move), fire: d.fire === true, ext: d.ext === true };
    });

    // Tria del mode a la sala d'espera (o a la pantalla final, abans de tornar a jugar)
    socket.on('mode:set', (data) => {
      const room = myScreenRoom();
      if (!room || (room.state !== 'lobby' && room.state !== 'game_over')) return;
      room.mode = modeOf(obj(data).mode);
      balanceTeams(room);
      emitLobby(io, room);
    });

    socket.on('game:start', (data) => {
      const room = myScreenRoom();
      if (!room || room.state !== 'lobby') return;
      if (room.players.filter((p) => p.connected).length < 2) return;
      room.mode = modeOf(obj(data).mode);
      balanceTeams(room);
      room.teamScore = { groc: 0, blau: 0 };
      emitLobby(io, room);
      startGame(io, room);
    });

    socket.on('game:restart', () => {
      const room = myScreenRoom();
      if (!room) return;
      room.players.forEach((p) => (p.score = 0));
      room.teamScore = { groc: 0, blau: 0 };
      emitLobby(io, room);
      startGame(io, room); // amb menys de 2 connectats, newRound torna la sala a "lobby" (game.toLobby)
    });

    socket.on('disconnect', () => {
      // Pantalla: esborra les seves sales al cap de 60 s
      for (const room of rooms.values()) {
        if (room.screenId === socket.id && !room.deleteTimer) {
          room.deleteTimer = setTimeout(() => deleteRoom(room), DELETE_MS);
        }
      }
      // Mòbil: queda desconnectat però no s'esborra (conserva color i punts)
      leavePlayer();
    });
  });
}

module.exports = { attach, rooms, emitLobby, balanceTeams };
