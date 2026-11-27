// Tankada · comandament mòbil (onada 1: entrada i espera · onada 2: joystick i FOC · onada 3: periscopi i vibració · onada 4: vista 3D)
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var QS = new URLSearchParams(location.search);
  var FAKE = QS.get('fake') === '1';
  // ?fake=1: sense servidor de joc; un socket mut i dades simulades (startFake)
  var socket = FAKE ? { on: function () {}, emit: function () {} } : io();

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
    if (gl) TKView3D.setMyColor(d.color);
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

  socket.on('state', onState);
  function onState(d) {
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
  }

  socket.on('map', onMap);
  function onMap(m) {
    if (!m || !m.walls) return;
    map = m;
    prev = cur = null; // ronda nova: no interpolem des de les posicions velles
    radarBg = null;
    if (gl) TKView3D.setMap(m);
  }

  function nameOf(id) { return (roster[id] && roster[id].name) || 'Algú'; }
  function vibrate(p) { if (navigator.vibrate) try { navigator.vibrate(p); } catch (e) {} }

  socket.on('event', onEvent);
  function onEvent(ev) {
    if (!ev || !me.joined) return;
    if (ev.type === 'hit') {
      var v = rowOf(cur, ev.victim);
      if (gl && v) TKView3D.explode(v[1], v[2], roster[ev.victim] && roster[ev.victim].color);
      if (ev.victim === me.id) vibrate([200, 100, 200]);
      else if (ev.by != null && ev.by === me.id) vibrate(40); // by null = desconnexió
    } else if (ev.type === 'round_end') {
      banner = ev.winner == null ? 'Empat' : ev.winner === me.id ? 'Guanyes la ronda!' : nameOf(ev.winner) + ' guanya';
    } else if (ev.type === 'game_over') {
      banner = ev.winner === me.id ? 'Has guanyat!' : nameOf(ev.winner) + ' guanya la partida';
    }
  }

  function rowOf(st, id) {
    var p = (st && st.p) || [];
    for (var i = 0; i < p.length; i++) if (p[i][0] === id) return p[i];
    return null;
  }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function lerpAngle(a, b, k) { return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k; }


  // ---- Vista 3D (onada 4); si no hi ha THREE o WebGL, periscopi 2D de reserva ----
  var glCanvas = $('gl'), radar = $('radar'), rctx = radar.getContext('2d'), radarBg = null;
  var gl = !!(window.TKView3D && TKView3D.init(glCanvas));
  $('game').classList.toggle('gl', gl);
  glCanvas.hidden = !gl;
  var deadAt = 0;

  // Posició interpolada d'una fila del state
  function interp(p, k) {
    var o = rowOf(prev, p[0]);
    return { x: o ? lerp(o[1], p[1], k) : p[1], y: o ? lerp(o[2], p[2], k) : p[2], a: o ? lerpAngle(o[3], p[3], k) : p[3] };
  }
  // Bales: no tenen id, s'interpolen només si el nombre no ha canviat
  function bulletsAt(k) {
    var b = cur.b || [], pb = prev && prev.b && prev.b.length === b.length ? prev.b : null;
    return b.map(function (q, i) { return pb ? [lerp(pb[i][0], q[0], k), lerp(pb[i][1], q[1], k)] : q; });
  }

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
    var dead = !!row && !alive;
    (gl ? glCanvas : scope).classList.toggle('dead', dead);
    if (!dead) deadAt = 0; else if (!deadAt) deadAt = Date.now();

    // Mida real del canvas del visor amb devicePixelRatio
    var dpr = window.devicePixelRatio || 1, W = Math.round(scope.clientWidth * dpr);
    if (!W) return;
    if (scope.width !== W) scope.width = scope.height = W;
    var k = Math.min(1, (Date.now() - curAt) / gap);

    // Càmera: el meu tanc (interpolat); si no en tinc, vista general del mapa
    var cam = row ? interp(row, k) : null;
    if (gl) draw3D(cam, k, dead, W, dpr);
    else draw2D(cam, k, W, dpr);
    drawRadar(cam);
  }

  function draw3D(cam, k, dead, W, dpr) {
    if (cam) cam.rise = dead ? Math.min(140, (Date.now() - deadAt) / 1000 * 25) : 0; // puja lentament
    TKView3D.render({
      cam: cam,
      tanks: (cur.p || []).map(function (p) {
        var q = interp(p, k), pl = roster[p[0]] || {};
        q.id = p[0]; q.alive = Number(p[4]) === 1; q.me = p[0] === me.id;
        q.color = pl.color || '#cccccc'; q.name = pl.name || '';
        return q;
      }),
      bullets: bulletsAt(k)
    });
    // Retícula: creu al centre i marques sobre el terra a 1,5, 3 i 6 rajoles davant del canó
    var ctx = sctx, R = W / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, W);
    if (!cam || cam.rise) return;
    var rect = scope.getBoundingClientRect(), sc = W / rect.width;
    ctx.strokeStyle = 'rgba(255,204,51,0.9)';
    ctx.fillStyle = '#ffcc33';
    ctx.lineWidth = Math.max(1, dpr);
    ctx.font = '600 ' + Math.round(11 * dpr) + 'px Inter, sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 3 * dpr; // llegible sobre terres clars
    ctx.beginPath();
    [60, 120, 240].forEach(function (d, i) {
      var p = TKView3D.project(cam.x + Math.cos(cam.a) * d, cam.y + Math.sin(cam.a) * d, 0);
      if (!p || !p.front) return;
      var y = (p.y - rect.top) * sc, w = R * (0.16 - i * 0.04);
      ctx.moveTo(R - w, y); ctx.lineTo(R + w, y);
      ctx.fillText(d / 40 * 10 + ' m', R + w + 4 * dpr, y + 4 * dpr);
    });
    ctx.stroke();
    var s = R * 0.07;
    ctx.strokeStyle = 'rgba(255,204,51,0.9)';
    ctx.beginPath();
    ctx.moveTo(R - s * 2, R); ctx.lineTo(R - s * 0.5, R);
    ctx.moveTo(R + s * 0.5, R); ctx.lineTo(R + s * 2, R);
    ctx.moveTo(R, R - s * 2); ctx.lineTo(R, R - s * 0.5);
    ctx.stroke();
  }

  // Periscopi 2D de reserva (zenital, girat perquè el canó apunti sempre amunt)
  function draw2D(cam, k, W, dpr) {
    var R = W / 2, ctx = sctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = TK_COLORS.bg;
    ctx.fillRect(0, 0, W, W);
    var cx, cy, ca;
    if (cam) { cx = cam.x; cy = cam.y; ca = cam.a; }
    else if (map) { cx = map.w * map.tile / 2; cy = map.h * map.tile / 2; ca = -Math.PI / 2; }
    else return;

    ctx.save();
    ctx.beginPath(); ctx.arc(R, R, R, 0, Math.PI * 2); ctx.clip();
    ctx.translate(R, R);
    ctx.scale(R / VIEW, R / VIEW);
    ctx.rotate(-ca - Math.PI / 2); // el canó apunta sempre amunt
    ctx.translate(-cx, -cy);
    if (map) TKDraw.drawMap(ctx, map);
    (cur.p || []).forEach(function (p) {
      var q = interp(p, k), pl = roster[p[0]];
      TKDraw.drawTank(ctx, q.x, q.y, q.a, pl ? pl.color : '#cccccc', Number(p[4]) === 1);
    });
    bulletsAt(k).forEach(function (b) { TKDraw.drawBullet(ctx, b[0], b[1]); });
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

  // Mini-radar zenital: parets del mapa (fons en memòria per mapa), jo i els altres tancs vius
  function drawRadar(cam) {
    radar.hidden = !map;
    if (!map) return;
    var sc = radar.width / (map.w * map.tile);
    if (!radarBg) {
      radarBg = document.createElement('canvas');
      radarBg.width = radar.width; radarBg.height = radar.height;
      var b = radarBg.getContext('2d'), t = map.tile * sc;
      b.fillStyle = 'rgba(0,0,0,0.55)'; b.fillRect(0, 0, radar.width, radar.height);
      b.fillStyle = 'rgba(230,225,210,0.7)';
      map.walls.forEach(function (row, r) {
        for (var c = 0; c < row.length; c++) if (row[c] === '1') b.fillRect(c * t, r * t, Math.ceil(t), Math.ceil(t));
      });
    }
    rctx.clearRect(0, 0, radar.width, radar.height);
    rctx.drawImage(radarBg, 0, 0);
    (cur.p || []).forEach(function (p) {
      if (p[0] === me.id || Number(p[4]) !== 1) return;
      rctx.fillStyle = (roster[p[0]] && roster[p[0]].color) || '#cccccc';
      rctx.beginPath(); rctx.arc(p[1] * sc, p[2] * sc, 4, 0, Math.PI * 2); rctx.fill();
    });
    if (!cam) return;
    rctx.save(); // jo: triangle groc que apunta on mira el canó
    rctx.translate(cam.x * sc, cam.y * sc); rctx.rotate(cam.a);
    rctx.fillStyle = TK_COLORS.accent; rctx.strokeStyle = '#000'; rctx.lineWidth = 1.5;
    rctx.beginPath(); rctx.moveTo(8, 0); rctx.lineTo(-5, -5); rctx.lineTo(-5, 5); rctx.closePath(); rctx.fill(); rctx.stroke();
    rctx.restore();
  }
  requestAnimationFrame(frame);

  // ---- Mode ?fake=1[&seed=N][&biome=volca]: mapa de /debug/map, el meu tanc (amb el joystick) i 3 bots ----
  if (FAKE) startFake();
  function startFake() {
    var seed = QS.get('seed') || Math.floor(Math.random() * 1e6), forced = QS.get('biome');
    var cols = TK_COLORS.tanks;
    me = { id: 'me', color: cols[0], code: 'TEST', name: 'Tu', joined: true };
    ['Tu', 'Ona', 'Pau', 'Laia'].forEach(function (n, i) {
      var id = i ? 'b' + i : 'me';
      roster[id] = { id: id, name: n, color: cols[i], score: i % 2, connected: true };
    });
    document.documentElement.style.setProperty('--me', me.color);
    $('hudName').textContent = me.name;
    if (gl) TKView3D.setMyColor(me.color);
    var demo = Object.assign({ biome: 'bosc', seed: 1, decor: [], spawns: [
      { x: 100, y: 100, angle: 0.5 }, { x: 860, y: 460, angle: -2.6 }, { x: 860, y: 100, angle: 2.6 }, { x: 100, y: 460, angle: -0.5 }] }, TKDraw.DEMO_MAP);
    fetch('/debug/map?seed=' + encodeURIComponent(seed))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch(function () { return demo; })
      .then(function (m) {
        if (!m || !m.walls || !m.spawns || m.spawns.length < 4) m = demo;
        if (forced) m.biome = forced;
        runFake(m);
      });
  }

  function runFake(m) {
    var t = m.tile, ids = ['me', 'b1', 'b2', 'b3'];
    var solid = function (x, y) { return (m.walls[Math.floor(y / t)] || '1')[Math.floor(x / t)] !== '0'; };
    var blocked = function (x, y) { return solid(x - 13, y - 13) || solid(x + 13, y - 13) || solid(x - 13, y + 13) || solid(x + 13, y + 13); };
    var tk = ids.map(function (id, i) { var s = m.spawns[i]; return { id: id, x: s.x, y: s.y, a: s.angle, alive: 1, cool: 1 + i }; });
    var shots = [], lastFire = false, dt = 1 / 30, tick = 0;
    var near = tk.slice(1).sort(function (p, q) { return Math.hypot(p.x - tk[0].x, p.y - tk[0].y) - Math.hypot(q.x - tk[0].x, q.y - tk[0].y); })[0];
    tk[0].a = Math.atan2(near.y - tk[0].y, near.x - tk[0].x); // per a les captures: comença mirant el bot més proper
    function shoot(p) {
      shots.push({ x: p.x + Math.cos(p.a) * 20, y: p.y + Math.sin(p.a) * 20, vx: Math.cos(p.a) * 260, vy: Math.sin(p.a) * 260, by: p.id, life: 3 });
    }
    function drive(p, turn, move) {
      p.a += turn * 3 * dt;
      var nx = p.x + Math.cos(p.a) * move * 110 * dt, ny = p.y + Math.sin(p.a) * move * 110 * dt, hit = false;
      if (!blocked(nx, p.y)) p.x = nx; else hit = true; // llisca per les parets (X i Y per separat)
      if (!blocked(p.x, ny)) p.y = ny; else hit = true;
      return hit;
    }
    onMap(m);
    setInterval(function () {
      tick++;
      tk.forEach(function (p, i) {
        if (!p.alive) return;
        if (i === 0) { // jo: el joystick i el FOC de la pantalla
          drive(p, input.turn, input.move);
          if (input.fire && !lastFire) shoot(p);
          lastFire = input.fire;
          return;
        }
        if (drive(p, Math.sin(tick / 40 + i * 2) * 0.6, 0.7)) p.a += 0.8; // bot: fa eses i gira si xoca
        if ((p.cool -= dt) < 0) { p.cool = 2 + i * 0.5; shoot(p); }
      });
      shots = shots.filter(function (b) {
        b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
        if (b.life < 0 || solid(b.x, b.y)) return false;
        for (var j = 0; j < tk.length; j++) {
          var p = tk[j];
          if (p.alive && p.id !== b.by && Math.hypot(p.x - b.x, p.y - b.y) < 14) {
            p.alive = 0;
            onEvent({ type: 'hit', victim: p.id, by: b.by });
            setTimeout(function () { this.alive = 1; }.bind(p), 4000); // reviu per seguir provant
            return false;
          }
        }
        return true;
      });
      onState({
        t: Date.now(), s: 'playing',
        p: tk.map(function (p) { return [p.id, Math.round(p.x), Math.round(p.y), Math.round(p.a * 100) / 100, p.alive]; }),
        b: shots.map(function (b) { return [Math.round(b.x), Math.round(b.y)]; })
      });
    }, 33);
  }
})();
