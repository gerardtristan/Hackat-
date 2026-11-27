// Tankada · comandament mòbil (onada 1: entrada i espera)
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var socket = io();

  // Estat del jugador
  var me = { id: null, color: null, code: '', name: '', joined: false };
  var ERRORS = { no_room: 'Aquesta sala no existeix', full: 'Sala plena', name_taken: 'Aquest nom ja està agafat' };

  var codeIn = $('code'), nameIn = $('name'), btn = $('joinBtn'), errEl = $('error');

  // Mostra només una de les tres seccions
  function show(id) {
    ['join', 'wait', 'game'].forEach(function (s) { $(s).hidden = s !== id; });
  }

  // Codi: només lletres, en majúscules mentre s'escriu
  function cleanCode(v) { return (v || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); }
  codeIn.addEventListener('input', function () { codeIn.value = cleanCode(codeIn.value); });
  codeIn.value = cleanCode(new URLSearchParams(location.search).get('code'));

  // Nom recordat (localStorage pot fallar en mode privat)
  try { nameIn.value = localStorage.getItem('tk_name') || ''; } catch (e) {}
  (codeIn.value.length === 4 ? nameIn : codeIn).focus();

  function join() { socket.emit('player:join', { code: me.code, name: me.name }); }

  $('joinForm').addEventListener('submit', function (e) {
    e.preventDefault();
    me.code = cleanCode(codeIn.value);
    me.name = nameIn.value.trim().slice(0, 12);
    if (me.code.length !== 4) { errEl.textContent = 'Escriu el codi de 4 lletres'; return; }
    if (!me.name) { errEl.textContent = 'Escriu el teu nom'; return; }
    try { localStorage.setItem('tk_name', me.name); } catch (e2) {}
    errEl.textContent = '';
    btn.disabled = true;
    join();
  });

  socket.on('join:ok', function (d) {
    me.id = d.id; me.color = d.color; me.joined = true;
    btn.disabled = false;
    document.documentElement.style.setProperty('--me', d.color);
    $('waitName').textContent = $('hudName').textContent = me.name;
    $('waitMsg').textContent = d.waiting ? 'Espera la propera ronda' : 'Espera que comenci la partida';
    show('wait');
  });

  socket.on('join:error', function (d) {
    me.joined = false;
    btn.disabled = false;
    errEl.textContent = ERRORS[d && d.reason] || 'No has pogut entrar. Torna-ho a provar';
    show('join');
  });

  // Reconnexió: torna a entrar amb el mateix codi i nom
  socket.on('connect', function () { if (me.joined) join(); });

  socket.on('lobby', function (d) {
    var players = (d && d.players) || [];
    var list = $('players');
    list.textContent = '';
    players.forEach(function (p) {
      if (p.id === me.id) $('myScore').textContent = $('hudScore').textContent = p.score;
      var li = document.createElement('li'), dot = document.createElement('i');
      dot.style.background = p.color;
      li.appendChild(dot);
      li.appendChild(document.createTextNode(p.name)); // textNode: el nom no s'interpreta com a HTML
      if (!p.connected) li.className = 'off';
      list.appendChild(li);
    });
    $('nPlayers').textContent = players.length;
  });

  socket.on('state', function (d) {
    if (!me.joined || !d) return;
    // Fora del lobby passem a la vista de joc (placeholder fins a l'onada 2)
    // (qui espera la propera ronda encara no surt a d.p i es queda a l'espera)
    var inGame = (d.p || []).some(function (r) { return r[0] === me.id; });
    var view = d.s !== 'lobby' && inGame ? 'game' : 'wait';
    if ($(view).hidden) show(view);
    // TODO onada 2: guardar d.p / d.b i dibuixar el periscopi
  });

  socket.on('map', function (m) {
    // TODO onada 2: guardar el mapa per al periscopi (TKDraw.drawMap)
  });

  socket.on('event', function (ev) {
    // TODO onada 2: vibració en morir / en fer un impacte, rètols de ronda
  });
})();
