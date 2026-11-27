// Pantalla gran: crea la sala, mostra codi + QR i la sala d'espera
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var socket = io();

  $('url').textContent = location.origin + '/play';

  // En cada connexió (també reconnexions) demanem sala nova
  socket.on('connect', function () {
    $('status').classList.add('hidden');
    socket.emit('screen:create', {});
  });
  socket.on('disconnect', function () {
    $('status').textContent = 'Connexió perduda. Reconnectant...';
    $('status').classList.remove('hidden');
  });

  socket.on('room:created', function (msg) {
    $('code').textContent = msg.code;
    $('qr').innerHTML = '';
    if (window.QRCode) new QRCode($('qr'), { text: location.origin + '/play?code=' + msg.code, width: 220, height: 220 });
    renderLobby([]);
  });

  socket.on('lobby', function (msg) { renderLobby(msg.players || []); });

  // Llista de jugadors amb color, nom i punts (gris si desconnectat)
  function renderLobby(players) {
    var ul = $('players');
    ul.innerHTML = '';
    if (!players.length) {
      var e = document.createElement('li');
      e.className = 'empty';
      e.textContent = 'Escaneja el QR per entrar';
      ul.appendChild(e);
    }
    players.forEach(function (p) {
      var li = document.createElement('li');
      if (!p.connected) li.className = 'off';
      var sw = document.createElement('span');
      sw.className = 'sw';
      sw.style.background = p.color;
      var name = document.createElement('span');
      name.className = 'name';
      name.textContent = p.name; // textContent: el nom ve de l'usuari
      var pts = document.createElement('span');
      pts.className = 'pts';
      pts.textContent = p.score + ' pts';
      li.append(sw, name, pts);
      ul.appendChild(li);
    });
    var on = players.filter(function (p) { return p.connected; }).length;
    $('start').disabled = on < 2;
    $('hint').textContent = on < 2 ? 'Calen 2 jugadors connectats' : 'Tot a punt. Prem Començar';
  }

  $('start').onclick = function () { socket.emit('game:start', {}); };

  // TODO onada 2: canvas de partida, interpolació, marcador i rètols
  socket.on('map', function (map) { /* TODO: desar mapa i mostrar #game */ });
  socket.on('state', function (st) { /* TODO: guardar els dos últims states i dibuixar amb rAF */ });
  socket.on('event', function (ev) { /* TODO: hit (esclat), round_end, game_over */ });

  renderLobby([]);
})();
