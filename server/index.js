// Servidor de Tankada: Express per a les pàgines i Socket.IO per al joc
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const rooms = require('./rooms');
const { generate } = require('./map');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, '..', 'public');

const app = express();
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));
app.get('/screen', (req, res) => res.sendFile(path.join(PUBLIC, 'screen', 'index.html')));
app.get('/play', (req, res) => res.sendFile(path.join(PUBLIC, 'play', 'index.html')));
app.get('/health', (req, res) => res.send('ok'));
// Mapa sencer (amb spawns) per als modes ?fake=1; sense llavor numèrica, una d'aleatòria
app.get('/debug/map', (req, res) => {
  const n = Number(req.query.seed);
  res.json(generate(req.query.seed && Number.isFinite(n) ? n : Date.now()));
});
app.get('/favicon.ico', (req, res) => res.status(204).end()); // sense icona: evita el 404 a la consola
app.use(express.static(PUBLIC));

const server = http.createServer(app);
// destroyUpgrade: false perquè Socket.IO no talli els WebSockets del kart
const io = new Server(server, { pingInterval: 10000, pingTimeout: 5000, destroyUpgrade: false }); // detecta mòbils perduts en ~15 s
rooms.attach(io);
// Ales de Cendra, el segon joc de la web: tot sota /ales i el namespace "/ales"
require('../ales-de-cendra/server').mount(app, io);
// Turbo Kart, el tercer joc: tot sota /kart; el seu WebSocket és qualsevol upgrade que no sigui /socket.io
require('../turbo-kart/server').mount(app, server);

server.listen(PORT, () => console.log(`Tankada a http://localhost:${PORT}`));
