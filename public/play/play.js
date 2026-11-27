// Tankada · comandament mòbil (onada 1: entrada i espera · onada 2: joystick, FOC i estat)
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
    playing = id === 'game';
    document.documentElement.classList.toggle('playing', playing);
    if (!playing) releaseAll();
  }

  // ---- Controls (onada 2) ----
  var playing = false;
  var input = { turn: 0, move: 0, fire: false }, sent = { turn: 0, move: 0, fire: false };
  var lastSend = 0, sendTimer = null;
  var joyId = null, fireId = null; // identificador del toc (Touch.identifier o 'mouse')
  var joyEl = $('joy'), knob = $('knob'), fireEl = $('fire');

  // Envia només si ha canviat, com a màxim cada 50 ms; l'últim estat sempre acaba sortint
  function flush() {
    sendTimer = null;
    if (input.turn === sent.turn && input.move === sent.move && input.fire === sent.fire) return;
    var wait = 50 - (Date.now() - lastSend);
    if (wait > 0) { sendTimer = setTimeout(flush, wait); return; }
    sent = { turn: input.turn, move: input.move, fire: input.fire };
    lastSend = Date.now();
    socket.emit('input', sent);
  }
  function update() { if (!sendTimer) flush(); }

  // Eix amb zona morta del 20%, reescalat a -1..1 i arrodonit a 2 decimals
  function axis(v) {
    var a = Math.abs(v);
    if (a < 0.2) return 0;
    return Math.round(Math.sign(v) * Math.min(1, (a - 0.2) / 0.8) * 100) / 100;
  }

  function joyMove(x, y) {
    var r = joyEl.getBoundingClientRect(), R = r.width / 2;
    var dx = (x - r.left - R) / R, dy = (y - r.top - R) / R;
    var len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; } // la palanca no surt de la base
    knob.style.transform = 'translate(' + dx * R * 0.6 + 'px,' + dy * R * 0.6 + 'px)';
    input.turn = axis(dx); input.move = axis(-dy);
    update();
  }
  function joyEnd() { joyId = null; knob.style.transform = ''; input.turn = input.move = 0; update(); }
  function setFire(on, id) { fireId = on ? id : null; fireEl.classList.toggle('on', on); input.fire = on; update(); }
  function releaseAll() { if (joyId !== null) joyEnd(); if (fireId !== null) setFire(false); }

  // Un toc nou: si cau al FOC dispara, si cau a la meitat esquerra mou el joystick
  function press(id, x, y, target) {
    if (fireId === null && fireEl.contains(target)) setFire(true, id);
    else if (joyId === null && x < innerWidth / 2) { joyId = id; joyMove(x, y); }
  }
  function release(id) { if (id === joyId) joyEnd(); if (id === fireId) setFire(false); }

  // Pantalla completa en un gest de l'usuari (a iPhone no existeix o falla: s'ignora)
  function goFull() {
    var el = document.documentElement, fn = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!fn || document.fullscreenElement || document.webkitFullscreenElement) return;
    try { var p = fn.call(el); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }

  // Tocs: preventDefault només a la vista de joc (al formulari els inputs han de funcionar)
  function onTouch(e) {
    if (!playing) return;
    if (e.cancelable) e.preventDefault();
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      if (e.type === 'touchstart') press(t.identifier, t.clientX, t.clientY, t.target);
      else if (e.type === 'touchmove') { if (t.identifier === joyId) joyMove(t.clientX, t.clientY); }
      else release(t.identifier);
    }
    if (e.type === 'touchend') goFull(); // touchend compta com a gest d'usuari
  }
  ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (t) {
    document.addEventListener(t, onTouch, { passive: false });
  });

  // Ratolí, per provar-ho a l'ordinador
  document.addEventListener('mousedown', function (e) { if (playing) press('mouse', e.clientX, e.clientY, e.target); });
  document.addEventListener('mousemove', function (e) { if (joyId === 'mouse') joyMove(e.clientX, e.clientY); });
  document.addEventListener('mouseup', function () { if (playing) { release('mouse'); goFull(); } });
  window.addEventListener('blur', releaseAll);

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
    goFull(); // gest de l'usuari: aprofitem per demanar pantalla completa
    join();
  });

  socket.on('join:ok', function (d) {
    me.id = d.id; me.color = d.color; me.joined = true;
    sent = { turn: 0, move: 0, fire: false }; update(); // el servidor posa l'input a zero en entrar: reenvia el que tinc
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

  // Text del periscopi segons l'estat (el periscopi de veritat és de l'onada 3)
  var scopeMsg = $('scopeMsg'), lastS = null, cdStart = 0;
  socket.on('state', function (d) {
    if (!me.joined || !d) return;
    // Fora del lobby, vista de joc (també qui espera la propera ronda)
    var view = d.s !== 'lobby' ? 'game' : 'wait';
    if ($(view).hidden) show(view);
    if (d.s === 'countdown' && lastS !== 'countdown') cdStart = Date.now();
    lastS = d.s;
    if (!playing) return;
    var row = (d.p || []).filter(function (r) { return r[0] === me.id; })[0];
    var msg = '', num = false;
    if (!row) msg = 'Espera la propera ronda';
    else if (d.s === 'countdown') { msg = String(Math.max(1, 3 - Math.floor((Date.now() - cdStart) / 1000))); num = true; }
    else if (Number(row[4]) !== 1) msg = 'Eliminat'; // alive pot ser 1/0 o true/false
    if (scopeMsg.textContent !== msg) scopeMsg.textContent = msg;
    scopeMsg.classList.toggle('num', num);
    // TODO onada 3: guardar d.p / d.b i dibuixar el periscopi
  });

  socket.on('map', function (m) {
    // TODO onada 2: guardar el mapa per al periscopi (TKDraw.drawMap)
  });

  socket.on('event', function (ev) {
    // TODO onada 2: vibració en morir / en fer un impacte, rètols de ronda
  });
})();
