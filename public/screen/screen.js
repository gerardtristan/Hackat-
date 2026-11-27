// Pantalla gran: crea la sala, sala d'espera, partida vista des de dalt i marcador
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var FAKE = /[?&]fake=1/.test(location.search);
  // En mode fake no hi ha servidor: un socket de mentida amb els mateixos handlers
  var socket = FAKE ? fakeSocket() : io();
  var SIDE = 300; // amplada del marcador lateral (igual que #side a l'HTML)

  var players = [];        // últim lobby
  var map = null;          // últim map
  var prev = null, cur = null; // dos últims state, amb .at = temps d'arribada
  var countdownAt = 0;     // quan ha entrat a countdown
  var roundMsg = null;     // {text, until}
  var booms = [];          // esclats actius {x, y, at}
  var connected = false;
  var lastBeep = 0;        // últim número del compte enrere que ha sonat
  var biomeUntil = 0;      // fins quan es veu el nom del bioma
  // Capa estàtica per map: terra (+ taques de cremat) + parets + vinyeta, pintada un cop
  var ground = null, walls = null, layer = document.createElement('canvas');
  var mode = 'classica';   // mode actual (ve del lobby)
  var teams = null;        // punts per equip (Equips)
  var liveSc = null, scKey = ''; // punts en temps real (Rei)
  var kills = {}, firstKill = {}, killSeq = 0; // baixes de la ronda, per a "Millor jugada"
  var TEAM = { groc: '#ffcc33', blau: '#4aa3ff' }, TEAM_NAME = { groc: 'Groc', blau: 'Blau' };

  $('url').textContent = location.origin + '/play';

  // En cada connexió (també reconnexions) demanem sala nova
  // Render free tarda 30-50 s a despertar: avisem si no connecta en 1 s
  setTimeout(function () { if (!connected) $('status').classList.remove('hidden'); }, 1000);
  socket.on('connect', function () {
    connected = true;
    $('status').classList.add('hidden');
    socket.emit('screen:create', {});
  });
  socket.on('disconnect', function () {
    connected = false;
    $('status').textContent = 'Connexió perduda. Reconnectant...';
    $('status').classList.remove('hidden');
  });

  socket.on('room:created', function (msg) {
    $('code').textContent = msg.code;
    $('code2').textContent = msg.code;
    $('qr').innerHTML = '';
    if (window.QRCode) new QRCode($('qr'), { text: location.origin + '/play?code=' + msg.code, width: 220, height: 220 });
    showLobby();
    renderLobby([]);
  });

  socket.on('lobby', function (msg) {
    if (msg.mode) mode = msg.mode;
    teams = msg.teams || null;
    paintMode();
    renderLobby(msg.players || []);
  });

  // Selector de mode: el triat es marca i s'envia; el lobby confirma el definitiu
  var modeBtns = document.querySelectorAll('#modes button');
  function paintMode() {
    modeBtns.forEach(function (b) {
      b.classList.toggle('on', b.dataset.mode === mode);
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    });
  }
  modeBtns.forEach(function (b) {
    b.onclick = function () { audio(); mode = b.dataset.mode; paintMode(); renderLobby(players); socket.emit('mode:set', { mode: mode }); };
  });
  paintMode();

  // Fila de jugador: color, nom i punts (gris si desconnectat)
  function playerRow(p, ptsText) {
    var li = document.createElement('li');
    if (!p.connected) li.className = 'off';
    if (mode === 'equips' && TEAM[p.team]) li.style.boxShadow = 'inset 6px 0 0 ' + TEAM[p.team]; // franja de l'equip
    var sw = document.createElement('span');
    sw.className = 'sw';
    sw.style.background = p.color;
    var name = document.createElement('span');
    name.className = 'name';
    name.textContent = p.name; // textContent: el nom ve de l'usuari
    var pts = document.createElement('span');
    pts.className = 'pts';
    pts.textContent = ptsText;
    li.append(sw, name, pts);
    return li;
  }

  function renderLobby(list) {
    players = list;
    var ul = $('players');
    ul.innerHTML = '';
    if (!list.length) {
      var e = document.createElement('li');
      e.className = 'empty';
      e.textContent = 'Escaneja el QR per entrar';
      ul.appendChild(e);
    }
    list.forEach(function (p) { ul.appendChild(playerRow(p, p.score + ' pts')); });
    var on = list.filter(function (p) { return p.connected; }).length;
    $('start').disabled = on < 2;
    $('hint').textContent = on < 2 ? 'Calen 2 jugadors connectats' : 'Tot a punt. Prem Començar';
    renderScore();
  }

  // Marcador lateral ordenat per punts; en Equips, punts d'equip i jugadors agrupats; en Rei, punts en viu
  function renderScore() {
    var sc = $('score');
    sc.innerHTML = '';
    var pts = function (p) { return mode === 'rei' && liveSc ? (liveSc[p.id] || 0) : p.score; };
    var list = players.slice().sort(function (a, b) { return pts(b) - pts(a); });
    var add = function (p) { sc.appendChild(playerRow(p, pts(p))); };
    if (mode !== 'equips') return list.forEach(add);
    ['groc', 'blau'].forEach(function (t) {
      var h = playerRow({ name: 'Equip ' + TEAM_NAME[t], color: TEAM[t], connected: true }, teams ? teams[t] || 0 : 0);
      h.className = 'team';
      h.style.color = TEAM[t];
      sc.appendChild(h);
      list.filter(function (p) { return p.team === t; }).forEach(add);
    });
    list.filter(function (p) { return !TEAM[p.team]; }).forEach(add);
  }

  // Els clics són gestos d'usuari: hi creem/reprenem l'AudioContext
  $('start').onclick = function () { audio(); socket.emit('game:start', { mode: mode }); };
  $('restart').onclick = function () { audio(); socket.emit('game:restart', {}); };

  function showLobby() {
    $('lobby').classList.remove('hidden');
    $('game').classList.add('hidden');
    $('final').classList.add('hidden');
  }

  // --- Partida ---
  socket.on('map', function (m) {
    map = m;
    prev = cur = null; // ronda nova: no interpolem des de les posicions velles
    buildLayer();
    resetFx();
    kills = {}; firstKill = {}; killSeq = 0; // ronda nova
    var B = window.BIOMES || {};
    $('biome').textContent = (B[m.biome] || B.bosc || { nomCatala: '' }).nomCatala;
    biomeUntil = performance.now() + 2200;
    $('lobby').classList.add('hidden');
    $('final').classList.add('hidden');
    $('game').classList.remove('hidden');
    resize();
  });

  socket.on('state', function (st) {
    st.at = performance.now();
    if (st.s === 'countdown' && (!cur || cur.s !== 'countdown')) countdownAt = st.at;
    if (st.s === 'playing' && cur && cur.s === 'countdown') tone(880, 0.25, 'square', 0.12);
    if (st.s === 'playing' && cur && st.b.length > cur.b.length) shot();
    if (map) stateFx(st, cur);
    if (st.sc && JSON.stringify(st.sc) !== scKey) { scKey = JSON.stringify(st.sc); liveSc = st.sc; renderScore(); }
    prev = cur;
    cur = st;
    if (st.s === 'lobby') showLobby(); // la sala ha tornat a lobby
  });

  socket.on('event', function (ev) {
    if (ev.type === 'hit') onHit(ev);
    else if (ev.type === 'kill') onKill(ev);
    else if (ev.type === 'burn') { igniteSnd(); var q = tankOf(ev.victim); if (q) burst(q[1], q[2], 14, 90, 0.5, 3, -4, 0.9, FIRE); }
    else if (ev.type === 'extinguished') { extinguishSnd(); var e = tankOf(ev.id); if (e) burst(e[1], e[2], 16, 70, 0.9, 4, 10, 0.93, ['rgba(235,240,245,0.7)', 'rgba(200,210,220,0.5)']); }
    else if (ev.type === 'pickup') { pickupSnd(); var k = tankOf(ev.id); if (k) burst(k[1], k[2], 14, 120, 0.5, 2.2, -3, 0.88, [KC[ev.tipus] || '#fff', '#fff']); }
    else if (ev.type === 'round_end') {
      var text = ev.team ? 'Equip ' + (TEAM_NAME[ev.team] || ev.team) + ' guanya la ronda' : ev.winner == null ? 'Empat' : nameOf(ev.winner) + ' guanya la ronda';
      roundMsg = { text: text, sub: bestPlay(), until: performance.now() + 3000 };
      fanfare([523, 659, 784]);
    } else if (ev.type === 'game_over') {
      fanfare([523, 659, 784, 1047, 784, 1047]);
      var p = byId(ev.winner), w = $('winner');
      $('flabel').textContent = ev.team ? '' : 'Guanya la partida';
      w.textContent = ev.team ? "Guanya l'Equip " + (TEAM_NAME[ev.team] || ev.team) : p ? p.name : 'Empat';
      w.style.color = ev.team ? TEAM[ev.team] || '#ffcc33' : p ? p.color : '#ffcc33';
      w.style.fontSize = ev.team ? '96px' : '';
      $('best').textContent = mode === 'rei' ? '' : bestPlay();
      $('final').classList.remove('hidden');
    }
  });

  function tankOf(id) { return cur && cur.p.find(function (q) { return q[0] === id; }); }

  // Registre de baixes (els noms van per textContent: vénen de l'usuari)
  function onKill(ev) {
    var feed = $('feed'), li = document.createElement('li');
    var who = function (id) {
      var s = document.createElement('span');
      s.className = 'who'; s.textContent = nameOf(id); s.style.color = colorOf(id, 0);
      return s;
    };
    var other = ev.by != null && ev.by !== ev.victim;
    if (ev.causa === 'foc') li.append(who(ev.victim), " s'ha cremat");
    else if (ev.causa === 'tempesta') li.append(who(ev.victim), ' ha caigut a la tempesta');
    else if (other) li.append(who(ev.by), ' ha destruït ', who(ev.victim));
    else li.append(who(ev.victim), " s'ha destruït");
    feed.appendChild(li);
    while (feed.children.length > 5) feed.removeChild(feed.firstChild);
    if (other) {
      kills[ev.by] = (kills[ev.by] || 0) + 1;
      if (!(ev.by in firstKill)) firstKill[ev.by] = killSeq++;
    }
  }
  // Més baixes a la ronda; si empaten, qui ha fet la primera
  function bestPlay() {
    var best = null;
    for (var id in kills) {
      if (best === null || kills[id] > kills[best] || (kills[id] === kills[best] && firstKill[id] < firstKill[best])) best = id;
    }
    return best === null ? '' : 'Millor jugada: ' + nameOf(best) + ' (' + kills[best] + (kills[best] === 1 ? ' baixa)' : ' baixes)');
  }

  // Esclat a l'última posició coneguda del tanc mort (by pot ser null)
  function onHit(ev) {
    boom();
    var q = tankOf(ev.victim);
    if (q) {
      booms.push({ x: q[1], y: q[2], at: performance.now() });
      explode(q[1], q[2], colorOf(q[0], 0));
      scorch(q[1], q[2]);
    }
  }

  // Esclat de ~0,6 s: llampec central i ona expansiva (les partícules van a part)
  var BOOM_MS = 600;
  function drawBooms(now) {
    booms = booms.filter(function (e) { return now - e.at < BOOM_MS; });
    booms.forEach(function (e) {
      var k = (now - e.at) / BOOM_MS;
      ctx.globalAlpha = Math.max(0, 1 - k * 2.5);
      ctx.fillStyle = '#fff3c0';
      ctx.beginPath();
      ctx.arc(e.x, e.y, 26 * (1 - k), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = '#ffcc33';
      ctx.lineWidth = 3 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 12 + 50 * k, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }

  // --- Capa estàtica i efectes ---
  function buildLayer() {
    ground = window.makeGroundCanvas(map);
    walls = window.makeWallCanvas(map);
    layer.width = ground.width;
    layer.height = ground.height;
    compose();
  }
  function compose() {
    var g = layer.getContext('2d'), W = layer.width, H = layer.height;
    g.drawImage(ground, 0, 0);
    g.drawImage(walls, 0, 0);
    var vg = g.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.45)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);
  }
  // Taca de cremat al terra: dura tota la ronda (el map nou crea un terra nou)
  function scorch(x, y) {
    if (!ground) return;
    var g = ground.getContext('2d');
    var rg = g.createRadialGradient(x, y, 2, x, y, 30);
    rg.addColorStop(0, 'rgba(10,8,6,0.85)');
    rg.addColorStop(0.6, 'rgba(20,16,12,0.45)');
    rg.addColorStop(1, 'rgba(20,16,12,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, 30, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(10,8,6,0.5)'; g.lineWidth = 2;
    g.beginPath();
    for (var i = 0; i < 9; i++) {
      var a = i * 0.7 + Math.random() * 0.5, r = 22 + Math.random() * 16;
      g.moveTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.stroke();
    compose();
  }

  // Partícules: piscina fixa (sense allocations per frame)
  var FX_N = 600, fx = [];
  for (var fi = 0; fi < FX_N; fi++) fx.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, grow: 0, drag: 1, color: '#fff' });
  var fxNext = 0;
  function spawn(x, y, vx, vy, life, size, grow, drag, color) {
    var p = fx[fxNext];
    fxNext = (fxNext + 1) % FX_N; // si s'omple, reciclem la més vella
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life; p.size = size; p.grow = grow; p.drag = drag; p.color = color;
  }
  function burst(x, y, n, speed, life, size, grow, drag, colors) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
      spawn(x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.6 + Math.random() * 0.4), size, grow, drag, colors[i % colors.length]);
    }
  }
  // Mort: foc, fum, metralla amb el color del tanc
  function explode(x, y, color) {
    burst(x, y, 34, 220, 0.6, 3.5, -3, 0.9, ['#ffe08a', '#ffb030', '#ff6a1a', '#e6402a']);
    burst(x, y, 16, 60, 1.6, 6, 14, 0.94, ['rgba(60,58,55,0.8)', 'rgba(90,88,84,0.7)']);
    burst(x, y, 12, 320, 0.9, 2.5, 0, 0.92, ['#1d2024', color]);
  }

  // Rastres d'erugues: anell de punts [x, y, angle, temps]
  var TR_N = 900, TR_MS = 4000, tr = new Float32Array(TR_N * 4), trHead = 0, trCount = 0;
  var lastTrack = {}, odo = {}; // per tanc: últim punt del rastre i distància recorreguda
  function resetFx() {
    trCount = 0; lastTrack = {}; booms = []; flashes.length = 0;
    fx.forEach(function (p) { p.life = 0; });
    initAmbient();
  }
  var flashes = []; // fogonades {x, y, a, at}

  // A cada state: rastres, fogonades (bala nova prop d'un tanc) i espurnes (rebot)
  function stateFx(st, old) {
    var now = st.at;
    st.p.forEach(function (q) {
      var id = q[0], alive = q[4] === true || q[4] === 1, l = lastTrack[id];
      if (!alive) return;
      if (!l) { lastTrack[id] = { x: q[1], y: q[2] }; return; }
      var d = Math.hypot(q[1] - l.x, q[2] - l.y);
      if (d > 40) { l.x = q[1]; l.y = q[2]; return; } // teletransport (spawn): sense rastre
      if (d < 5) return;
      odo[id] = (odo[id] || 0) + d;
      l.x = q[1]; l.y = q[2];
      var i = trHead * 4;
      tr[i] = q[1]; tr[i + 1] = q[2]; tr[i + 2] = q[3]; tr[i + 3] = now % 1e6;
      trHead = (trHead + 1) % TR_N;
      trCount = Math.min(TR_N, trCount + 1);
    });
    // Bales: emparellem amb la més propera de l'state anterior per saber-ne la velocitat
    st.bv = st.b.map(function (b) {
      var best = null, bd = 14 * 14, bj = -1;
      if (old) old.b.forEach(function (o, j) {
        var dd = (b[0] - o[0]) * (b[0] - o[0]) + (b[1] - o[1]) * (b[1] - o[1]);
        if (dd < bd) { bd = dd; best = o; bj = j; }
      });
      if (!best) { muzzle(b, st); return null; }
      var v = [b[0] - best[0], b[1] - best[1]], pv = old.bv && old.bv[bj];
      if (pv) {
        var dot = v[0] * pv[0] + v[1] * pv[1], m = Math.hypot(v[0], v[1]) * Math.hypot(pv[0], pv[1]);
        if (m > 4 && dot < 0.85 * m) burst(best[0], best[1], 8, 160, 0.25, 1.8, -4, 0.85, ['#fff6c8', '#ffcc33']);
      }
      return v;
    });
  }
  // Fogonada al canó del tanc més proper a una bala nova
  function muzzle(b, st) {
    var best = null, bd = 36 * 36;
    st.p.forEach(function (q) {
      var dd = (b[0] - q[1]) * (b[0] - q[1]) + (b[1] - q[2]) * (b[1] - q[2]);
      if (dd < bd && (q[4] === true || q[4] === 1)) { bd = dd; best = q; }
    });
    if (!best) return;
    var x = best[1] + Math.cos(best[3]) * 20, y = best[2] + Math.sin(best[3]) * 20;
    if (flashes.length > 8) flashes.shift();
    flashes.push({ x: x, y: y, a: best[3], at: st.at });
    burst(x, y, 5, 50, 0.5, 3, 8, 0.9, ['rgba(200,200,190,0.6)']);
  }

  // Ambient per bioma: poques partícules que es mouen i fan la volta al mapa
  var AMB = {
    bosc: { n: 16, vx: [10, 25], vy: [6, 16], size: 3, colors: ['#7fa040', '#b07a2a', '#5f8a2e'], leaf: true },
    desert: { n: 40, vx: [70, 120], vy: [-6, 6], size: 1.6, colors: ['rgba(245,225,180,0.45)'] },
    neu: { n: 60, vx: [8, 22], vy: [25, 45], size: 2, colors: ['rgba(255,255,255,0.9)', 'rgba(235,245,255,0.75)'] },
    volca: { n: 45, vx: [-6, 6], vy: [-28, -10], size: 1.8, colors: ['rgba(70,66,64,0.8)', 'rgba(110,104,100,0.6)', 'rgba(70,66,64,0.8)', '#ff8a2a'] },
    ruines: { n: 0 }
  };
  var amb = [], ambCfg = AMB.ruines;
  function rand(r) { return r[0] + Math.random() * (r[1] - r[0]); }
  function initAmbient() {
    ambCfg = AMB[map && map.biome] || AMB.bosc;
    amb.length = 0;
    var W = map.w * map.tile, H = map.h * map.tile;
    for (var i = 0; i < ambCfg.n; i++) {
      amb.push({ x: Math.random() * W, y: Math.random() * H, vx: rand(ambCfg.vx), vy: rand(ambCfg.vy), ph: Math.random() * 7, color: ambCfg.colors[i % ambCfg.colors.length] });
    }
  }
  function drawAmbient(dt, now) {
    var W = map.w * map.tile, H = map.h * map.tile, s = ambCfg.size;
    for (var i = 0; i < amb.length; i++) {
      var p = amb[i];
      p.x += (p.vx + Math.sin(now / 700 + p.ph) * 8) * dt;
      p.y += p.vy * dt;
      if (p.x < -5) p.x += W + 10; else if (p.x > W + 5) p.x -= W + 10;
      if (p.y < -5) p.y += H + 10; else if (p.y > H + 5) p.y -= H + 10;
      ctx.fillStyle = p.color;
      if (ambCfg.leaf) {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(now / 500 + p.ph);
        ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else ctx.fillRect(p.x, p.y, s, s);
    }
  }

  function drawTracks(now) {
    if (!trCount) return;
    var t = now % 1e6;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (var n = 0; n < trCount; n++) {
      var i = ((trHead - 1 - n + TR_N) % TR_N) * 4, age = t - tr[i + 3];
      if (age < 0) age += 1e6;
      if (age > TR_MS) break; // els més nous primer: la resta encara són més vells
      ctx.globalAlpha = 1 - age / TR_MS;
      var c = Math.cos(tr[i + 2]), s = Math.sin(tr[i + 2]);
      // dues marques, una per eruga (a ±9 px del centre, perpendiculars a la marxa)
      ctx.fillRect(tr[i] - s * 9 - 2, tr[i + 1] + c * 9 - 2, 4, 4);
      ctx.fillRect(tr[i] + s * 9 - 2, tr[i + 1] - c * 9 - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
  }

  function drawFx(dt) {
    for (var i = 0; i < FX_N; i++) {
      var p = fx[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= p.drag; p.vy *= p.drag;
      p.size = Math.max(0.5, p.size + p.grow * dt);
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Fogonada de ~120 ms: con de llum al canó
  function drawFlashes(now) {
    for (var i = 0; i < flashes.length; i++) {
      var f = flashes[i], k = (now - f.at) / 120;
      if (k < 0 || k > 1) continue;
      ctx.save();
      ctx.translate(f.x, f.y); ctx.rotate(f.a);
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = '#ffcc33';
      ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(16, 0); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff6d0';
      ctx.beginPath(); ctx.arc(2, 0, 4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  // Tanc detallat (cap en un cercle de radi ~14): ombra, erugues animades, cos, torreta i canó
  function drawTankHD(x, y, a, color, alive, dist, team) {
    ctx.save();
    ctx.translate(x + 3, y + 4);
    ctx.rotate(a);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-12, -12, 24, 24);
    ctx.restore();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#111317';
    // erugues amb tacs que llisquen segons la distància recorreguda
    ctx.fillStyle = alive ? '#1d2024' : '#2a2a2a';
    ctx.fillRect(-11, -12, 22, 7);
    ctx.fillRect(-11, 5, 22, 7);
    ctx.fillStyle = alive ? '#4a4e55' : '#3a3a3a';
    var off = -(dist % 4);
    for (var tx = -11 + off + 4; tx < 11; tx += 4) { ctx.fillRect(tx, -12, 1.5, 7); ctx.fillRect(tx, 5, 1.5, 7); }
    // cos
    ctx.fillStyle = alive ? color : '#3b3936';
    ctx.fillRect(-9, -7, 18, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(-9, -7, 18, 3);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-9, 3, 18, 4);
    ctx.strokeRect(-9, -7, 18, 14);
    if (team && alive) { ctx.fillStyle = team; ctx.fillRect(-9, -7, 5, 14); ctx.strokeRect(-9, -7, 5, 14); } // franja de l'equip (darrere)
    // canó
    ctx.fillStyle = alive ? '#2b2e33' : '#2a2a2a';
    ctx.fillRect(2, -2, 17, 4);
    ctx.strokeRect(2, -2, 17, 4);
    ctx.fillRect(16, -2.8, 4, 5.6);
    // torreta
    ctx.fillStyle = alive ? color : '#3b3936';
    ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath(); ctx.arc(-1.5, -1.5, 2.5, 0, Math.PI * 2); ctx.fill();
    if (team && alive) { ctx.strokeStyle = team; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();
  }

  // --- Estats del tanc (flags: 1 crema, 2 reparant, 4 escut, 8 turbo, 16 rebot+, 32 triple) ---
  var FIRE = ['#ffe08a', '#ffb030', '#ff6a1a', '#e6402a'];
  // Sota el tanc: ratlles de turbo cap enrere
  function drawUnder(x, y, a, f, now) {
    if (!(f & 8)) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.strokeStyle = '#a8e6ff'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    for (var i = -1; i <= 1; i++) {
      var ph = (now / 220 + i * 0.37 + 1) % 1;
      ctx.globalAlpha = 0.8 * (1 - ph);
      ctx.beginPath(); ctx.moveTo(-13 - ph * 10, i * 7); ctx.lineTo(-24 - ph * 22, i * 7); ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  // Sobre el tanc: foc i fum, anella de reparació, escut i petites insígnies
  function drawOver(x, y, f, e, now) {
    var TAU = Math.PI * 2;
    if (f & 1) {
      // foc parat mentre repara: només fum
      if (!(f & 2)) {
        var gl = ctx.createRadialGradient(x, y, 2, x, y, 26);
        gl.addColorStop(0, 'rgba(255,150,40,' + (0.35 + Math.random() * 0.15) + ')');
        gl.addColorStop(1, 'rgba(255,90,20,0)');
        ctx.fillStyle = gl;
        ctx.beginPath(); ctx.arc(x, y, 26, 0, TAU); ctx.fill();
        for (var n = 0; n < 2; n++) spawn(x + (Math.random() - 0.5) * 16, y + (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 20, -35 - Math.random() * 35, 0.45, 3.5, -5, 0.96, FIRE[(Math.random() * 4) | 0]);
      }
      if (Math.random() < 0.5) spawn(x + (Math.random() - 0.5) * 8, y - 6, (Math.random() - 0.5) * 12, -25, 1.3, 4, 11, 0.98, 'rgba(45,43,41,0.55)');
      if (e && e[0] > 0) arcRing(x, y, 19, Math.min(1, e[0] / 5), '#ff7a2a'); // temps de foc que queda
    }
    if (f & 2) {
      arcRing(x, y, 22, e ? Math.max(0, Math.min(1, e[1])) : 0, '#5be37a');
      wrench(x + 17, y - 17);
    }
    if (f & 4) {
      var r = 22 + Math.sin(now / 250) * 1.2, bg = ctx.createRadialGradient(x - 6, y - 6, 2, x, y, r);
      bg.addColorStop(0, 'rgba(200,240,255,0.10)');
      bg.addColorStop(0.75, 'rgba(110,200,255,0.18)');
      bg.addColorStop(1, 'rgba(140,215,255,0.45)');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(180,230,255,0.85)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r - 4, Math.PI * 1.1, Math.PI * 1.4); ctx.stroke();
    }
    var bx = x - ((f & 16 ? 1 : 0) + (f & 32 ? 1 : 0) - 1) * 8;
    if (f & 16) { badge('rebot', bx, y + 24); bx += 16; }
    if (f & 32) badge('triple', bx, y + 24);
  }
  // Anella de progrés k (0..1) amb fons fosc
  function arcRing(x, y, r, k, color) {
    ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); ctx.stroke();
    ctx.lineCap = 'butt';
  }
  // Clau anglesa sobre un disc fosc
  function wrench(x, y) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(20,22,26,0.85)';
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = '#e9e6dc'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -1); ctx.lineTo(0, 6); ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, -3.5, 3, Math.PI * 0.7, Math.PI * 2.3); ctx.stroke(); // boca oberta amunt
    ctx.restore();
    ctx.lineCap = 'butt';
  }
  function badge(t, x, y) {
    ctx.fillStyle = 'rgba(20,22,26,0.85)';
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.scale(0.6, 0.6); icon(t); ctx.restore();
  }

  // --- Power-ups: icones de canvas (radi ~10 a escala 1) ---
  var KC = { escut: '#6fd3ff', turbo: '#ffd23a', rebot: '#7be07b', triple: '#ff8a8a', extintor: '#ff5a3a' };
  function icon(t) {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = '#111317'; ctx.lineWidth = 1.5;
    ctx.fillStyle = KC[t] || '#cfcfcf';
    ctx.beginPath();
    if (t === 'escut') {
      ctx.moveTo(0, -8); ctx.lineTo(7, -5); ctx.lineTo(6, 2); ctx.quadraticCurveTo(4, 6, 0, 9);
      ctx.quadraticCurveTo(-4, 6, -6, 2); ctx.lineTo(-7, -5); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (t === 'turbo') {
      ctx.moveTo(2, -9); ctx.lineTo(-5, 1); ctx.lineTo(0, 1); ctx.lineTo(-2, 9); ctx.lineTo(5, -2); ctx.lineTo(0, -2);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (t === 'rebot') {
      ctx.strokeStyle = KC.rebot; ctx.lineWidth = 2.5;
      ctx.moveTo(-8, -3); ctx.lineTo(-3, 5); ctx.lineTo(2, -5); ctx.lineTo(7, 3); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(3, 3); ctx.lineTo(7, 3); ctx.lineTo(7.5, -1); ctx.stroke();
    } else if (t === 'triple') {
      ctx.strokeStyle = KC.triple; ctx.lineWidth = 2;
      [-0.5, 0, 0.5].forEach(function (a) {
        var ex = Math.sin(a) * 9, ey = 6 - Math.cos(a) * 13;
        ctx.moveTo(0, 6); ctx.lineTo(ex, ey);
      });
      ctx.stroke();
      [-0.5, 0, 0.5].forEach(function (a) {
        ctx.beginPath(); ctx.arc(Math.sin(a) * 9, 6 - Math.cos(a) * 13, 2.5, 0, Math.PI * 2); ctx.fill();
      });
    } else if (t === 'extintor') {
      ctx.rect(-4, -4, 8, 13); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e9e6dc'; ctx.fillRect(-4, 0, 8, 3);
      ctx.fillStyle = '#9aa0a8'; ctx.fillRect(-2, -8, 4, 4);
      ctx.strokeStyle = '#e9e6dc'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(2, -7); ctx.quadraticCurveTo(7, -8, 7, -3); ctx.stroke();
    } else {
      ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill(); // tipus desconegut: taca genèrica
    }
    ctx.lineCap = 'butt';
  }
  function drawPowerups(now) {
    (cur.k || []).forEach(function (k) {
      var x = k[1], y = k[2], bob = Math.sin(now / 350 + x * 0.05) * 2.5, pulse = 0.5 + 0.5 * Math.sin(now / 250 + y);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.ellipse(x, y + 12, 10 - bob, 3.5, 0, 0, Math.PI * 2); ctx.fill();
      y += bob - 3;
      ctx.globalAlpha = 0.25 + 0.35 * pulse;
      ctx.strokeStyle = KC[k[0]] || '#fff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, 15 + pulse * 3, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(20,22,26,0.88)';
      ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 2; ctx.stroke();
      ctx.save(); ctx.translate(x, y); icon(k[0]); ctx.restore();
    });
  }

  // --- Zona: turó (Rei) o tempesta (Clàssica/Equips) ---
  function drawHill(now) {
    var z = cur.z;
    if (!z || mode !== 'rei') return;
    ctx.fillStyle = 'rgba(255,204,51,' + (0.13 + 0.05 * Math.sin(now / 300)) + ')';
    ctx.beginPath(); ctx.arc(z[0], z[1], z[2], 0, Math.PI * 2); ctx.fill();
    ctx.setLineDash([12, 8]); ctx.lineDashOffset = -now / 40;
    ctx.strokeStyle = '#ffcc33'; ctx.lineWidth = 3; ctx.stroke();
    ctx.setLineDash([]);
  }
  // Fora del cercle: enfosquit i ratlles de tempesta (piscina petita, un sol stroke)
  var storm = [];
  for (var si = 0; si < 90; si++) storm.push({ x: Math.random() * 960, y: Math.random() * 560, v: 200 + Math.random() * 160 });
  function drawStorm(dt, now) {
    var z = cur.z;
    if (!z || mode === 'rei') return;
    var W = map.w * map.tile, H = map.h * map.tile;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip(); // tot retallat al mapa (el cercle pot sortir-ne)
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(z[0], z[1], z[2], 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(38,18,60,0.5)';
    ctx.fill('evenodd');
    ctx.clip('evenodd');
    ctx.strokeStyle = 'rgba(205,185,255,0.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    storm.forEach(function (p) {
      p.x += p.v * dt; p.y += p.v * 0.35 * dt;
      if (p.x > W + 20) p.x -= W + 40;
      if (p.y > H + 20) p.y -= H + 40;
      ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 18, p.y - 6);
    });
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(190,130,255,' + (0.6 + 0.3 * Math.sin(now / 200)) + ')'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(z[0], z[1], z[2], 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // Bala amb estela curta en la direcció contrària al moviment
  function drawBulletHD(x, y, v) {
    if (v) {
      ctx.strokeStyle = 'rgba(255,230,160,0.45)';
      ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - v[0] * 2.5, y - v[1] * 2.5); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - v[0] * 1.2, y - v[1] * 1.2); ctx.stroke();
    }
    TKDraw.drawBullet(ctx, x, y);
  }

  // --- So amb Web Audio (sense fitxers) ---
  var ac = null;
  var muted = false;
  try { muted = localStorage.getItem('tk_muted') === '1'; } catch (e) {}
  function audio() {
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
    } catch (e) {}
  }
  function canPlay() { return !muted && ac && ac.state === 'running'; }
  // Nota simple que s'apaga; delay en segons
  function tone(freq, dur, type, vol, delay) {
    if (!canPlay()) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + dur);
    return o;
  }
  // Tret: nota curta que baixa de to
  function shot() {
    var o = tone(700, 0.1, 'square', 0.05);
    if (o) { o.frequency.setValueAtTime(700, ac.currentTime); o.frequency.exponentialRampToValueAtTime(120, ac.currentTime + 0.1); }
  }
  // Explosió: soroll blanc filtrat que s'apaga
  function boom() {
    if (!canPlay()) return;
    var len = Math.floor(ac.sampleRate * 0.5), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    var src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = buf;
    f.type = 'lowpass';
    f.frequency.value = 900;
    g.gain.value = 0.3;
    src.connect(f).connect(g).connect(ac.destination);
    src.start();
  }
  // Soroll filtrat amb escombrada de freqüència (encendre's i apagar)
  function noise(dur, type, f0, f1, vol) {
    if (!canPlay()) return;
    var len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    var src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime;
    src.buffer = buf;
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(ac.destination);
    src.start();
  }
  function igniteSnd() { noise(0.45, 'bandpass', 300, 2600, 0.35); tone(150, 0.3, 'sawtooth', 0.04); }
  function extinguishSnd() { noise(0.6, 'highpass', 5000, 1200, 0.18); }
  function pickupSnd() { tone(660, 0.08, 'square', 0.06); tone(990, 0.08, 'square', 0.06, 0.07); tone(1320, 0.14, 'triangle', 0.08, 0.14); }
  function fanfare(notes) {
    notes.forEach(function (n, i) { tone(n, 0.22, 'triangle', 0.12, i * 0.14); });
  }

  // Botó de silenci (el clic també serveix per crear l'àudio)
  function paintMute() {
    $('mute').innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>' +
      (muted ? '<path d="M17 9l5 6M22 9l-5 6"/>' : '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>') + '</svg>';
    $('mute').setAttribute('aria-label', muted ? 'Activa el so' : 'Silencia');
    $('mute').setAttribute('aria-pressed', String(muted));
  }
  $('mute').onclick = function () {
    muted = !muted;
    try { localStorage.setItem('tk_muted', muted ? '1' : '0'); } catch (e) {}
    audio();
    paintMute();
  };
  paintMute();

  function byId(id) { return players.find(function (p) { return p.id === id; }); }
  function nameOf(id) { var p = byId(id); return p ? p.name : '?'; }

  // Canvas a pantalla completa amb devicePixelRatio
  var canvas = $('canvas'), ctx = canvas.getContext('2d');
  function resize() {
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
  }
  addEventListener('resize', resize);

  // Angle pel camí curt
  function lerpAngle(a, b, k) {
    var d = b - a;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return a + d * k;
  }

  function frame() {
    requestAnimationFrame(frame);
    var now = performance.now();
    updateBanner(now);
    if (!map || !cur || $('game').classList.contains('hidden')) return;

    var dpr = window.devicePixelRatio || 1;
    var W = map.w * map.tile, H = map.h * map.tile, pad = 24;
    var areaW = innerWidth - SIDE, areaH = innerHeight;
    var sc = Math.max(0.1, Math.min((areaW - pad * 2) / W, (areaH - pad * 2) / H));
    var ox = (areaW - W * sc) / 2, oy = (areaH - H * sc) / 2;
    // Sacsejada subtil durant els primers 200 ms d'un esclat
    if (booms.some(function (e) { return now - e.at < 200; })) { ox += Math.random() * 6 - 3; oy += Math.random() * 6 - 3; }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = TK_COLORS.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * ox, dpr * oy);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(layer, 0, 0, W, H);
    var dt = Math.min(0.05, (now - (lastFrame || now)) / 1000);
    lastFrame = now;
    drawTracks(now);
    drawHill(now);
    drawPowerups(now);

    // Interpolació per temps d'arribada: anem un interval enrere, de prev a cur
    var k = 1;
    if (prev && cur.at > prev.at) k = Math.min(1, (now - cur.at) / (cur.at - prev.at));
    var old = {};
    if (prev) prev.p.forEach(function (q) { old[q[0]] = q; });

    ctx.font = '600 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    cur.p.forEach(function (q, i) {
      var o = old[q[0]] || q;
      var x = o[1] + (q[1] - o[1]) * k, y = o[2] + (q[2] - o[2]) * k;
      var a = lerpAngle(o[3], q[3], k);
      var alive = q[4] === true || q[4] === 1;
      var p = byId(q[0]), f = alive ? q[5] | 0 : 0;
      drawUnder(x, y, a, f, now);
      drawTankHD(x, y, a, colorOf(q[0], i), alive, odo[q[0]] || 0, mode === 'equips' && p && TEAM[p.team]);
      if (f) drawOver(x, y, f, cur.fx && cur.fx[q[0]], now);
      ctx.font = '600 12px Inter, sans-serif'; ctx.textAlign = 'center';
      if (!alive && Math.random() < 0.12) spawn(x, y, 0, -15, 1.4, 3, 8, 0.98, 'rgba(70,68,65,0.5)'); // carcassa que fumeja
      if (p) {
        // contorn fosc: el nom es llegeix fins i tot sobre la neu
        ctx.lineWidth = 3; ctx.lineJoin = 'round';
        ctx.strokeStyle = alive ? 'rgba(0,0,0,.7)' : 'rgba(0,0,0,.35)';
        ctx.strokeText(p.name, x, y - TKDraw.TANK_R - 8);
        ctx.fillStyle = alive ? '#f4f1e6' : 'rgba(244,241,230,.4)';
        ctx.fillText(p.name, x, y - TKDraw.TANK_R - 8);
      }
    });

    // Bales: sense id, interpolem per índex només si el nombre no canvia
    var ob = prev && prev.b.length === cur.b.length ? prev.b : cur.b;
    cur.b.forEach(function (b, i) {
      drawBulletHD(ob[i][0] + (b[0] - ob[i][0]) * k, ob[i][1] + (b[1] - ob[i][1]) * k, cur.bv && cur.bv[i]);
    });
    drawFlashes(now);
    drawStorm(dt, now);
    drawFx(dt);
    drawBooms(now);
    drawAmbient(dt, now);
  }
  var lastFrame = 0;
  function colorOf(id, i) { var p = byId(id); return p ? p.color : TK_COLORS.tanks[i % 8]; }

  // Rètol central: compte enrere local (3 s) o resultat de la ronda
  function updateBanner(now) {
    var text = '', sub = '';
    if (cur && cur.s === 'countdown') {
      var n = Math.max(1, 3 - Math.floor((now - countdownAt) / 1000));
      text = String(n);
      if (n !== lastBeep) { lastBeep = n; tone(440, 0.12, 'square', 0.1); }
    } else {
      lastBeep = 0;
      if (roundMsg && now < roundMsg.until) { text = roundMsg.text; sub = roundMsg.sub || ''; }
    }
    if ($('bt').textContent !== text) $('bt').textContent = text;
    if ($('bs').textContent !== sub) $('bs').textContent = sub;
    $('biome').classList.toggle('on', now < biomeUntil);
  }

  resize();
  renderLobby([]);
  requestAnimationFrame(frame);

  // --- Mode ?fake=1: dades falses en local, pels mateixos handlers ---
  function fakeSocket() {
    var h = {};
    var fp = [
      { id: 'p1', name: 'Anna', color: TK_COLORS.tanks[0], score: 0, connected: true, tm: 'groc' },
      { id: 'p2', name: 'Biel', color: TK_COLORS.tanks[1], score: 0, connected: true, tm: 'blau' },
      { id: 'p3', name: 'Carla', color: TK_COLORS.tanks[2], score: 0, connected: true, tm: 'groc' },
      { id: 'p4', name: 'Dani', color: TK_COLORS.tanks[3], score: 0, connected: false, tm: 'blau' }
    ];
    var timer = null, roundNo = 0;
    // &mode=equips|rei|caos
    var fmode = (location.search.match(/[?&]mode=(\w+)/) || [])[1] || 'classica', fteams = { groc: 0, blau: 0 };
    function fire(name, data) { if (h[name]) h[name](data); }
    function lobby() {
      fire('lobby', {
        mode: fmode,
        teams: fmode === 'equips' ? Object.assign({}, fteams) : undefined,
        players: fp.map(function (p) { return Object.assign({}, p, { team: fmode === 'equips' ? p.tm : null }); })
      });
    }

    // Mapa de cada ronda falsa: /debug/map amb una llavor nova (?biome=X prova llavors fins trobar-lo).
    // Si el backend no hi és: DEMO_MAP amb el bioma demanat o "bosc".
    var want = (location.search.match(/[?&]biome=(\w+)/) || [])[1];
    var fakeSeed = (+(location.search.match(/[?&]seed=(\d+)/) || [])[1]) || Math.floor(Math.random() * 1e6);
    function getMap(cb) {
      var tries = 0;
      (function next() {
        var seed = fakeSeed++;
        fetch('/debug/map?seed=' + seed)
          .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
          .then(function (m) {
            if (want && m.biome !== want && ++tries < 300) return next();
            cb(m);
          })
          .catch(function () { cb(Object.assign({}, TKDraw.DEMO_MAP, { biome: want || 'bosc', seed: seed, decor: [] })); });
      })();
    }

    // Una ronda: countdown 3 s, playing 6 s, round_end 3 s
    function round() {
      clearInterval(timer);
      getMap(play);
    }
    function play(m) {
      fire('map', m);
      var t0 = performance.now(), winner, ended = false, nextHit = 4.5, started = false, extra = fmode !== 'caos';
      var KT = ['escut', 'turbo', 'rebot', 'triple', 'extintor'], r0 = roundNo++;
      var spot = function (i, dx, dy) { var sp = m.spawns && m.spawns[i]; return sp ? [sp.x, sp.y] : [dx, dy]; };
      var kp = [spot(4, 200, 280), spot(5, 480, 120), spot(6, 760, 440)], hill = spot(7, 480, 280);
      var FL = [1, 2, 4 | 8, 16 | 32]; // cremant, reparant, escut+turbo, rebot+ i triple
      winner = Math.random() < 0.2 ? null : fp[Math.floor(Math.random() * fp.length)].id;
      // Tanc i a l'instant tp: òrbita petita al voltant del seu spawn
      function tankAt(i, tp) {
        var sp = m.spawns && m.spawns[i];
        var cx = sp ? sp.x : 240 + (i % 2) * 480, cy = sp ? sp.y : 160 + Math.floor(i / 2) * 240, r = sp ? 30 : 80;
        var ph = tp * 1.4 + i, ang = ph + Math.PI / 2;
        return [cx + Math.cos(ph) * r, cy + Math.sin(ph) * r, Math.atan2(Math.sin(ang), Math.cos(ang))];
      }
      timer = setInterval(function () {
        var t = (performance.now() - t0) / 1000;
        var s = t < 3 ? 'countdown' : (t < 9 || fmode === 'rei') ? 'playing' : 'round_end'; // Rei: sense rondes
        var tp = Math.max(0, t - 3);
        var p = fp.map(function (pl, i) {
          var k = tankAt(i, tp);
          var alive = s !== 'round_end' || pl.id === winner ? 1 : 0;
          return [pl.id, Math.round(k[0]), Math.round(k[1]), +k[2].toFixed(2), alive, alive && extra ? FL[i] : 0, 2];
        });
        // Bales que reboten d'una vora a l'altra (ona triangular) i trets dels tancs cada 1,2 s
        var tri = function (v, lo, hi) { var r = hi - lo, m = v % (2 * r); return lo + (m < r ? m : 2 * r - m); };
        var b = s === 'playing' ? [0, 1].map(function (j) {
          return [Math.round(tri(tp * 260 + j * 300, 50, 910)), Math.round(tri(tp * 180 + j * 170, 50, 510))];
        }) : [];
        if (s === 'playing') fp.forEach(function (pl, i) {
          var age = (tp + i * 0.3) % 1.2;
          if (age > 0.6 || tp < age) return;
          var k = tankAt(i, tp - age), d = 20 + 260 * age;
          b.push([Math.round(k[0] + Math.cos(k[2]) * d), Math.round(k[1] + Math.sin(k[2]) * d)]);
        });
        var st = { t: Math.round(t * 1000), p: p, b: b, s: s, k: [], z: null };
        if (extra) {
          st.fx = { p1: [5 - tp % 5, 0], p2: [3, (tp % 2.5) / 2.5] };
          st.k = kp.map(function (q, j) { return [KT[(r0 + j) % 5], q[0], q[1]]; });
        }
        if (fmode === 'rei') {
          st.z = [hill[0], hill[1], 70];
          st.sc = { p1: Math.floor(tp / 2), p2: Math.floor(tp / 3), p3: Math.floor(tp / 5), p4: 0 };
        } else if (extra && s === 'playing') st.z = [480, 280, Math.max(120, 500 - tp * 45)]; // tempesta tancant-se
        fire('state', st);
        if (s === 'playing' && !started) {
          started = true;
          fire('event', { type: 'kill', victim: 'p4', by: 'p2', causa: 'bala' });
          fire('event', { type: 'kill', victim: 'p3', by: 'p1', causa: 'foc' });
          if (extra) fire('event', { type: 'burn', victim: 'p1', by: 'p2' });
        }
        if (extra && s === 'playing' && Math.random() < 0.006) fire('event', { type: 'pickup', id: 'p3', tipus: 'escut' });
        // Hit fals cada ~1,5 s per veure els esclats (by null = desconnectat)
        if (s === 'playing' && t > nextHit) {
          nextHit = t + 1.5;
          var vic = fp[1 + Math.floor(Math.random() * 3)].id, causa = ['bala', 'foc', 'tempesta'][Math.floor(Math.random() * 3)];
          fire('event', { type: 'hit', victim: vic, by: causa === 'tempesta' ? null : 'p1' });
          fire('event', { type: 'kill', victim: vic, by: causa === 'tempesta' ? null : 'p1', causa: causa });
        }
        if (s === 'round_end' && !ended) {
          ended = true;
          fire('event', { type: 'hit', victim: fp[0].id, by: fp[1].id });
          var w = fp.find(function (pl) { return pl.id === winner; });
          var team = fmode === 'equips' ? (Math.random() < 0.5 ? 'groc' : 'blau') : null;
          if (team) { w = null; fteams[team]++; fp.forEach(function (pl) { if (pl.tm === team) pl.score++; }); }
          if (w) w.score++;
          lobby();
          fire('event', team ? { type: 'round_end', winner: null, team: team } : { type: 'round_end', winner: winner });
          setTimeout(function () {
            if (team && fteams[team] >= 5) { clearInterval(timer); fire('event', { type: 'game_over', winner: null, team: team }); }
            else if (w && w.score >= 5) { clearInterval(timer); fire('event', { type: 'game_over', winner: w.id }); }
            else round();
          }, 3000);
        }
      }, 1000 / 30);
    }

    setTimeout(function () {
      fire('connect');
      fire('room:created', { code: 'FAKE' });
      lobby();
      if (want || /[?&]mode=/.test(location.search)) round(); // ?biome=X o &mode=X: directe a la partida (per fer captures)
    }, 0);

    return {
      on: function (name, fn) { h[name] = fn; },
      emit: function (name, data) {
        if (name === 'mode:set') { fmode = (data && data.mode) || 'classica'; lobby(); }
        if (name === 'game:start') { fmode = (data && data.mode) || fmode; lobby(); round(); }
        if (name === 'game:restart') { fp.forEach(function (p) { p.score = 0; }); fteams = { groc: 0, blau: 0 }; lobby(); round(); }
      }
    };
  }
})();
