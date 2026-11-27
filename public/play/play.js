// Tankada · comandament mòbil (onada 1: entrada i espera · onada 2: joystick i FOC · onada 3: periscopi i vibració)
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
    retryUntil = 0; clearTimeout(retryTimer); // entrada manual: name_taken es mostra de seguida
    goFull(); // gest de l'usuari: aprofitem per demanar pantalla completa
    join();
  });

  socket.on('join:ok', function (d) {
    me.id = d.id; me.color = d.color; me.joined = true;
    retryUntil = 0;
    sent = { turn: 0, move: 0, fire: false }; update(); // el servidor posa l'input a zero en entrar: reenvia el que tinc
    btn.disabled = false;
    document.documentElement.style.setProperty('--me', d.color);
    $('waitName').textContent = $('hudName').textContent = me.name;
    $('waitMsg').textContent = d.waiting ? 'Espera la propera ronda' : 'Espera que comenci la partida';
    show('wait');
  });

  socket.on('join:error', function (d) {
    // Reconnexió: el servidor encara veu el socket antic (~15 s); reintentem cada 3 s fins a 20 s
    if (d && d.reason === 'name_taken' && Date.now() < retryUntil) {
      $('waitMsg').textContent = 'Reconnectant...';
      show('wait');
      clearTimeout(retryTimer);
      retryTimer = setTimeout(join, 3000);
      return;
    }
    retryUntil = 0;
    me.joined = false;
    btn.disabled = false;
    errEl.textContent = ERRORS[d && d.reason] || 'No has pogut entrar. Torna-ho a provar';
    show('join');
  });

  // Reconnexió: torna a entrar amb el mateix codi i nom
  var retryUntil = 0, retryTimer = null;
  socket.on('connect', function () {
    if (!me.joined) return;
    retryUntil = Date.now() + 20000;
    clearTimeout(retryTimer);
    join();
  });

  socket.on('lobby', function (d) {
    var players = (d && d.players) || [];
    var list = $('players');
    list.textContent = '';
    players.forEach(function (p) {
      roster[p.id] = p;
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

  // ---- Periscopi (onada 3) ----
  var scopeMsg = $('scopeMsg'), scope = $('scope'), sctx = scope.getContext('2d');
  var map = null, roster = {}; // id -> {name, color, score}
  var prev = null, cur = null, curAt = 0, gap = 33; // dos últims state per interpolar
  var lastS = null, cdStart = 0, banner = '';
  var VIEW = 240; // radi del periscopi en px del món (~6 rajoles)

  socket.on('state', function (d) {
    if (!me.joined || !d) return;
    // Fora del lobby, vista de joc (també qui espera la propera ronda)
    var view = d.s !== 'lobby' ? 'game' : 'wait';
    if ($(view).hidden) show(view);
    if (d.s === 'lobby') $('waitMsg').textContent = 'Espera que comenci la partida';
    if (d.s === 'countdown' && lastS !== 'countdown') cdStart = Date.now();
    lastS = d.s;
    var now = Date.now();
    if (cur) gap = Math.min(200, Math.max(10, now - curAt));
    prev = cur; cur = d; curAt = now;
  });

  socket.on('map', function (m) {
    if (!m || !m.walls) return;
    map = m;
    prev = cur = null; // ronda nova: no interpolem des de les posicions velles
  });

  function nameOf(id) { return (roster[id] && roster[id].name) || 'Algú'; }
  function vibrate(p) { if (navigator.vibrate) try { navigator.vibrate(p); } catch (e) {} }

  socket.on('event', function (ev) {
    if (!ev || !me.joined) return;
    if (ev.type === 'hit') {
      if (ev.victim === me.id) vibrate([200, 100, 200]);
      else if (ev.by != null && ev.by === me.id) vibrate(40); // by null = desconnexió
    } else if (ev.type === 'round_end') {
      banner = ev.winner == null ? 'Empat' : ev.winner === me.id ? 'Guanyes la ronda!' : nameOf(ev.winner) + ' guanya';
    } else if (ev.type === 'game_over') {
      banner = ev.winner === me.id ? 'Has guanyat!' : nameOf(ev.winner) + ' guanya la partida';
    }
  });

  function rowOf(st, id) {
    var p = (st && st.p) || [];
    for (var i = 0; i < p.length; i++) if (p[i][0] === id) return p[i];
    return null;
  }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function lerpAngle(a, b, k) { return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k; }

  function frame() {
    requestAnimationFrame(frame);
    if (!playing || !cur) return;
    var row = rowOf(cur, me.id), alive = row && Number(row[4]) === 1; // alive pot ser 1/0 o true/false

    // Text segons l'estat
    var msg = '', num = false;
    if (cur.s === 'round_end' || cur.s === 'game_over') msg = banner;
    else if (!row) msg = 'Espera la propera ronda';
    else if (cur.s === 'countdown') { msg = String(Math.max(1, 3 - Math.floor((Date.now() - cdStart) / 1000))); num = true; }
    else if (!alive) msg = 'Eliminat';
    if (scopeMsg.textContent !== msg) scopeMsg.textContent = msg;
    scopeMsg.classList.toggle('num', num);
    scope.classList.toggle('dead', !!row && !alive);

    // Mida real del canvas amb devicePixelRatio
    var dpr = window.devicePixelRatio || 1, W = Math.round(scope.clientWidth * dpr);
    if (!W) return;
    if (scope.width !== W) scope.width = scope.height = W;
    var R = W / 2, k = Math.min(1, (Date.now() - curAt) / gap);
    var ctx = sctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = TK_COLORS.bg;
    ctx.fillRect(0, 0, W, W);

    // Càmera: el meu tanc (interpolat); si no en tinc, el centre del mapa sense girar
    var cx, cy, ca;
    var old = rowOf(prev, me.id);
    if (row) {
      cx = old ? lerp(old[1], row[1], k) : row[1];
      cy = old ? lerp(old[2], row[2], k) : row[2];
      ca = old ? lerpAngle(old[3], row[3], k) : row[3];
    } else if (map) { cx = map.w * map.tile / 2; cy = map.h * map.tile / 2; ca = -Math.PI / 2; }
    else return;

    ctx.save();
    ctx.beginPath(); ctx.arc(R, R, R, 0, Math.PI * 2); ctx.clip();
    ctx.translate(R, R);
    ctx.scale(R / VIEW, R / VIEW);
    ctx.rotate(-ca - Math.PI / 2); // el canó apunta sempre amunt
    ctx.translate(-cx, -cy);
    if (map) TKDraw.drawMap(ctx, map);
    (cur.p || []).forEach(function (p) {
      var o = rowOf(prev, p[0]), pl = roster[p[0]];
      var x = o ? lerp(o[1], p[1], k) : p[1], y = o ? lerp(o[2], p[2], k) : p[2], a = o ? lerpAngle(o[3], p[3], k) : p[3];
      TKDraw.drawTank(ctx, x, y, a, pl ? pl.color : '#cccccc', Number(p[4]) === 1);
    });
    // Bales: no tenen id, s'interpolen només si el nombre no ha canviat
    var pb = prev && prev.b && prev.b.length === (cur.b || []).length ? prev.b : null;
    (cur.b || []).forEach(function (b, i) {
      TKDraw.drawBullet(ctx, pb ? lerp(pb[i][0], b[0], k) : b[0], pb ? lerp(pb[i][1], b[1], k) : b[1]);
    });
    ctx.restore();

    // Retícula fixa (sense girar): cercles de distància, línia vertical i creu de mira
    ctx.strokeStyle = 'rgba(255,204,51,0.25)';
    ctx.lineWidth = Math.max(1, dpr);
    ctx.beginPath();
    [80, 160].forEach(function (d) { var r = d * R / VIEW; ctx.moveTo(R + r, R); ctx.arc(R, R, r, 0, Math.PI * 2); });
    ctx.moveTo(R, R - 24 * R / VIEW); ctx.lineTo(R, 0);
    ctx.stroke();
    var my = R - 120 * R / VIEW, s = R * 0.08; // creu a 3 rajoles per davant del canó
    ctx.strokeStyle = 'rgba(255,204,51,0.85)';
    ctx.beginPath();
    ctx.moveTo(R - s, my); ctx.lineTo(R + s, my);
    ctx.moveTo(R, my - s); ctx.lineTo(R, my + s);
    ctx.stroke();
  }
  requestAnimationFrame(frame);
})();
