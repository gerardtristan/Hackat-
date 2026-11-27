// Servidor d'Ales de Cendra: tot viu sota /ales (HTTP) i el namespace "/ales" (Socket.IO),
// perquè el pugui muntar també el servidor de Tankada amb mount(app, io)
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const rooms = require('./rooms');
const TERRAIN = require('../public/shared/terrain');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, '..', 'public');

function mount(app, io) {
  const page = (f) => (req, res) => res.sendFile(path.join(PUBLIC, f));
  app.get(['/ales', '/ales/'], page('index.html'));
  app.get('/ales/screen', page('screen/index.html'));
  app.get('/ales/play', page('play/index.html'));
  app.get('/ales/health', (req, res) => res.send('ok'));
  // Terreny sencer per depurar (h com a array)
  app.get('/ales/debug/map', (req, res) => {
    const n = Number(req.query.seed);
    const t = TERRAIN.generate(req.query.seed && Number.isFinite(n) ? n : Date.now());
    res.json({ ...t, h: Array.from(t.h) });
  });
  app.use('/ales', express.static(PUBLIC));
  rooms.attach(io.of('/ales'));
}

// Executat directament: servidor propi
if (require.main === module) {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { pingInterval: 10000, pingTimeout: 5000 }); // detecta mòbils perduts en ~15 s
  mount(app, io);
  app.get('/', (req, res) => res.redirect('/ales/'));
  app.get('/health', (req, res) => res.send('ok'));
  app.get('/favicon.ico', (req, res) => res.status(204).end()); // sense icona: evita el 404 a la consola
  server.listen(PORT, () => console.log(`Ales de Cendra a http://localhost:${PORT}`));
}

module.exports = { mount };
