// Pantalla gran: crea la sala, sala d'espera, cel 3D amb tots els avions, marcador i rètols
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var FAKE = /[?&]fake=1/.test(location.search);
  var socket = FAKE ? fakeSocket() : io('/ales'); // en mode fake, un socket de mentida amb els mateixos handlers
  var PLAY_URL = location.origin + '/ales/play';
  var CENTER = new THREE.Vector3(200, 0, 200);
  var BIG = 2.2; // a la vista general els avions es dibuixen més grans perquè es vegin al projector

  var players = [];            // últim lobby
  var map = null;
  var prev = null, cur = null; // dos últims state, amb .at = temps d'arribada
  var countdownAt = 0, roundMsg = null, connected = false;
  var follow = null;           // id de l'avió seguit (null = vista general)
  var lastPos = {};            // última posició dibuixada de cada avió (per als esclats)
  var booms = [];

  var world = null;
  try { world = ACScene.create($('canvas'), { far: 1000, fogNear: 380, fogFar: 950, ash: 700, ashBox: 520, ashSize: 2.4 }); }
  catch (e) { $('status').textContent = 'Aquest navegador no té WebGL'; $('status').classList.remove('hidden'); }

  $('url').textContent = PLAY_URL;

  // En cada connexió (també reconnexions) demanem sala nova. Render free tarda a despertar.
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
    qr('qr', msg.code, 220);
    qr('qr2', msg.code, 96);
    showLobby();
    renderLobby([]);
  });
  function qr(id, code, size) {
    $(id).innerHTML = '';
    if (window.QRCode) new QRCode($(id), { text: PLAY_URL + '?code=' + code, width: size, height: size });
  }

  socket.on('lobby', function (msg) { if (msg.mode) gameMode = msg.mode; renderLobby(msg.players || []); });

  // Fila de jugador: color, nom i punts (gris si desconnectat)
  function playerRow(p, ptsText) {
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
    $('hint').textContent = on < 2 ? 'Calen 2 pilots connectats' : 'Tot a punt. Prem Començar';
    renderScore();
  }
  // Equips per ordre d'entrada: posicions parelles A, senars B
  var TEAMS = { A: '#ff8a3a', B: '#5fc8ff' };
  function teamOf(id) { return players.findIndex(function (p) { return p.id === id; }) % 2 ? 'B' : 'A'; }
  var kings = {}; // Rei del cel: ids dins la zona ara mateix

  // Marcador lateral ordenat per punts (agrupat per equips a Equips; amb /30 i barra al Rei); clic = seguir l'avió
  function renderScore() {
    var sc = $('score');
    sc.innerHTML = '';
    var sorted = players.slice().sort(function (a, b) { return b.score - a.score; });
    var row = function (p) {
      var li = playerRow(p, gameMode === 'rei' ? p.score + '/30' : p.score);
      if (p.id === follow) li.classList.add('sel');
      if (gameMode === 'equips') li.style.borderLeft = '4px solid ' + TEAMS[teamOf(p.id)];
      if (gameMode === 'rei') {
        var pc = Math.min(100, p.score / 30 * 100);
        li.style.background = 'linear-gradient(90deg, rgba(255,204,51,.28) ' + pc + '%, #1f2227 ' + pc + '%)';
        if (kings[p.id]) li.classList.add('king');
      }
      li.onclick = function () { director = false; setFollow(follow === p.id ? null : p.id); };
      sc.appendChild(li);
    };
    if (gameMode !== 'equips') return sorted.forEach(row);
    ['A', 'B'].forEach(function (t) {
      var members = sorted.filter(function (p) { return teamOf(p.id) === t; });
      var head = document.createElement('li');
      head.className = 'team';
      head.style.color = TEAMS[t];
      head.innerHTML = '<span class="name"></span><span class="pts"></span>';
      head.firstChild.textContent = 'Equip ' + t;
      head.lastChild.textContent = members.reduce(function (s, p) { return s + p.score; }, 0);
      sc.appendChild(head);
      members.forEach(row);
    });
  }
  function applyScores(scores) {
    if (!scores) return;
    players.forEach(function (p) { if (scores[p.id] != null) p.score = scores[p.id]; });
    renderScore();
  }

  // Els clics són gestos d'usuari: hi creem/reprenem l'AudioContext
  $('start').onclick = function () { audio(); socket.emit('game:start', { mode: mode }); };

  // Selector de mode (botons a l'HTML amb data-mode); ?mode=X el preselecciona
  var mode = (location.search.match(/[?&]mode=(\w+)/) || [])[1] || 'classica', gameMode = mode;
  function paintModes() {
    [].forEach.call(document.querySelectorAll('#modes button'), function (b) { b.classList.toggle('on', b.dataset.mode === mode); });
  }
  [].forEach.call(document.querySelectorAll('#modes button'), function (b) {
    b.onclick = function () { mode = b.dataset.mode; paintModes(); };
  });
  paintModes();
  $('restart').onclick = function () { audio(); socket.emit('game:restart', {}); };

  function showLobby() {
    $('lobby').classList.remove('hidden');
    $('game').classList.add('hidden');
    $('final').classList.add('hidden');
  }
  function showGame() {
    if (!$('game').classList.contains('hidden')) return;
    $('lobby').classList.add('hidden');
    $('game').classList.remove('hidden');
    if (world) world.resize();
  }

  // --- Partida ---
  socket.on('map', function (m) {
    map = m;
    prev = cur = null; // ronda nova: no interpolem des de les posicions velles
    if (world) world.setMap(m);
    $('biome').textContent = (world ? world.biome.nom : '') + (gameMode === 'caos' ? ' · CAOS' : '');
    renderScore(); // el mode pot haver canviat (equips, rei)
    $('final').classList.add('hidden');
    showGame();
  });

  var lastShot = 0;
  socket.on('state', function (st) {
    st.at = performance.now();
    if (st.s === 'countdown' && (!cur || cur.s !== 'countdown')) countdownAt = st.at;
    if (st.s === 'playing' && cur && cur.s === 'countdown') {
      tone(880, 0.3, 'square', 0.12);
      if (gameMode === 'caos') roundMsg = { text: 'CAOS', until: st.at + 1500 };
    }
    // Tret: hi ha més bales que abans (com a molt un so cada 70 ms)
    if (st.s === 'playing' && cur && st.b.length > cur.b.length && st.at - lastShot > 70) { lastShot = st.at; shot(); }
    prev = cur;
    cur = st;
    if (st.sc) applyScores(st.sc);
    if (st.s === 'lobby') showLobby(); // la sala ha tornat a lobby
    else if (map) showGame();
  });

  // Events: registre de baixes amb el color dels jugadors (els ids van com a {id}), so i esclat
  var CAUSES = { terra: "s'ha estavellat", pont: 'ha xocat amb un pont', avio: 'ha xocat amb un altre avió', foc: 'ha cremat del tot', tempesta: 'ha caigut a la tempesta', desconnexio: "s'ha desconnectat" };
  var POWERS = { escut: 'escut', turbo: 'turbo', triple: 'tret triple', extintor: '+1 extintor' };
  socket.on('event', function (ev) {
    var power = POWERS[ev.type] || ev.type;
    if (ev.t === 'kill') { feed([{ id: ev.by }, ' ha abatut ', { id: ev.victim }]); boom(ev.victim); explosion(); }
    else if (ev.t === 'crash') { feed([{ id: ev.victim }, ' ' + (CAUSES[ev.cause] || 'ha caigut')]); boom(ev.victim); explosion(); }
    else if (ev.t === 'burn') { feed([{ id: ev.victim }, ' crema']); whoosh(); }
    else if (ev.t === 'extinguished') feed([{ id: ev.id }, ' ha apagat el foc']);
    else if (ev.t === 'hit' && ev.shield) feed(["L'escut salva ", { id: ev.victim }]);
    else if (ev.t === 'pickup') { feed([{ id: ev.id }, ': ' + power]); powerUp(); }
    else if (ev.t === 'bridge') { feed([{ id: ev.id }, ' passa sota el pont: ' + power]); powerUp(); }
  });

  socket.on('round:end', function (msg) {
    applyScores(msg.scores);
    var txt = msg.team ? "Guanya l'equip " + msg.team : msg.winner == null ? 'Empat' : nameOf(msg.winner) + ' guanya la ronda';
    roundMsg = { text: txt, until: performance.now() + 3000 };
    fanfare([523, 659, 784]);
  });
  socket.on('game:end', function (msg) {
    applyScores(msg.scores);
    roundMsg = null;
    var p = byId(msg.winner);
    $('winner').textContent = p ? p.name : 'Empat';
    $('winner').style.color = p ? p.color : '#ffcc33';
    $('final').classList.remove('hidden');
    fanfare([523, 659, 784, 1047, 784, 1047]);
  });

  // Registre: últimes 5 línies, 6 s cadascuna. parts = textos i {id} (nom amb el seu color)
  function feed(parts) {
    var d = document.createElement('div');
    parts.forEach(function (x) {
      var s = document.createElement('span');
      if (typeof x === 'string') s.textContent = x;
      else { var p = byId(x.id); s.textContent = p ? p.name : '?'; s.style.color = p ? p.color : '#ffcc33'; }
      d.appendChild(s);
    });
    $('feed').prepend(d);
    while ($('feed').children.length > 5) $('feed').lastChild.remove();
    setTimeout(function () { d.remove(); }, 6000);
  }

  // Esclat: bola de foc que creix i s'apaga i una bufada de fum, a l'última posició de la víctima
  var fireGeo = new THREE.SphereGeometry(1, 10, 8);
  function boom(id) {
    var p = lastPos[id];
    if (!p || !world) return;
    [0xffa030, 0x2a2420].forEach(function (col, i) {
      var m = new THREE.Mesh(fireGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, depthWrite: false }));
      m.position.copy(p);
      world.scene.add(m);
      booms.push({ m: m, at: performance.now() + i * 150, dur: 700 + i * 600, size: 10 + i * 6 });
    });
  }
  function drawBooms(now) {
    booms = booms.filter(function (b) {
      var k = (now - b.at) / b.dur;
      if (k >= 1) { world.scene.remove(b.m); b.m.material.dispose(); return false; }
      k = Math.max(0, k);
      b.m.scale.setScalar(1 + b.size * k);
      b.m.material.opacity = 1 - k;
      return true;
    });
  }

  // --- Càmera: general (gira lentament) o seguiment en 3a persona ---
  function setFollow(id) {
    follow = id;
    renderScore();
  }
  // Auto-director: 10 s sense teclat ni ratolí durant playing -> segueix sol el combat més proper; tecla o clic el treu
  var director = false, idleAt = performance.now(), dirNext = 0;
  function wake() {
    idleAt = performance.now();
    if (director) { director = false; setFollow(null); }
  }
  addEventListener('mousedown', wake);
  addEventListener('mousemove', function () { if (!director) idleAt = performance.now(); });
  addEventListener('keydown', function (e) {
    wake();
    if (e.key === '0' || e.key === 'Escape') setFollow(null);
    else if (e.key >= '1' && e.key <= '8' && players[e.key - 1]) setFollow(players[e.key - 1].id);
  });
  // Tria: un avió de la parella viva més propera; si no n'hi ha, el líder viu
  function directorPick(list) {
    var alive = list.filter(function (q) { return q.alive; }), best = null, bd = Infinity;
    for (var i = 0; i < alive.length; i++) for (var j = i + 1; j < alive.length; j++) {
      var a = alive[i], b = alive[j], d = (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z);
      if (d < bd) { bd = d; best = a; }
    }
    if (!best && alive.length) best = alive.slice().sort(function (a, b) { return (byId(b.id) || { score: 0 }).score - (byId(a.id) || { score: 0 }).score; })[0];
    return best ? best.id : null;
  }
  function updateDirector(now, list) {
    if (!director && cur.s === 'playing' && now - idleAt > 10000) { director = true; dirNext = 0; }
    var followAlive = list.some(function (q) { return q.id === follow && q.alive; });
    if (director && (now > dirNext || !followAlive)) { dirNext = now + 8000; setFollow(directorPick(list)); }
    $('director').classList.toggle('hidden', !director);
  }

  var camTarget = new THREE.Vector3(), look = new THREE.Vector3();
  function updateCamera(now) {
    var cam = world.camera, p = follow && lastPos[follow];
    if (p) {
      var yaw = p.yaw;
      camTarget.set(p.x - Math.cos(yaw) * 18, p.y + 6, p.z - Math.sin(yaw) * 18);
      cam.position.lerp(camTarget, director ? 0.05 : 0.12); // el director canvia d'avió més suau
      look.set(p.x + Math.cos(yaw) * 10, p.y, p.z + Math.sin(yaw) * 10);
      cam.lookAt(look);
    } else {
      var a = now / 1000 * 0.03, R = 175; // y=250 i 55° d'inclinació: distància horitzontal 250/tan(55°)
      cam.position.set(CENTER.x + Math.cos(a) * R, 250, CENTER.z + Math.sin(a) * R);
      cam.lookAt(CENTER);
    }
  }

  function byId(id) { return players.find(function (p) { return p.id === id; }); }
  function nameOf(id) { var p = byId(id); return p ? p.name : '?'; }
  function colorOf(id, i) { var p = byId(id); return p ? p.color : AC_COLORS.planes[i % 8]; }
  function lerpAngle(a, b, k) { var d = b - a; return a + Math.atan2(Math.sin(d), Math.cos(d)) * k; }

  // Etiquetes HTML amb el nom, posades projectant la posició 3D
  var tags = {}, proj = new THREE.Vector3();
  function drawTags(list, scale) {
    var W = innerWidth, H = innerHeight, seen = {};
    list.forEach(function (q) {
      var el = tags[q.id];
      if (!el) { el = tags[q.id] = document.createElement('div'); el.className = 'tag'; $('labels').appendChild(el); }
      seen[q.id] = true;
      proj.set(q.x, q.y + 3.5 * scale, q.z).project(world.camera);
      var show = q.alive && proj.z < 1;
      el.style.display = show ? '' : 'none';
      if (!show) return;
      var p = byId(q.id), name = p ? p.name : q.id;
      if (el.textContent !== name) el.textContent = name;
      el.style.borderColor = q.color;
      el.style.outline = gameMode === 'equips' ? '2px solid ' + TEAMS[teamOf(q.id)] : '';
      el.style.color = kings[q.id] ? '#ffcc33' : '';
      el.style.left = ((proj.x + 1) / 2 * W) + 'px';
      el.style.top = ((1 - proj.y) / 2 * H) + 'px';
    });
    for (var id in tags) if (!seen[id]) tags[id].style.display = 'none';
  }

  function frame() {
    requestAnimationFrame(frame);
    var now = performance.now();
    updateBanner(now);
    if (!world || !cur || $('game').classList.contains('hidden')) return;

    // Interpolació per temps d'arribada: de prev a cur durant un interval
    var k = 1;
    if (prev && cur.at > prev.at) k = Math.min(1, (now - cur.at) / (cur.at - prev.at));
    var old = {};
    if (prev) prev.p.forEach(function (q) { old[q[0]] = q; });
    var list = cur.p.map(function (q, i) {
      var o = old[q[0]] || q, L = function (j) { return o[j] + (q[j] - o[j]) * k; };
      var it = { id: q[0], x: L(1), y: L(2), z: L(3), yaw: lerpAngle(o[4], q[4], k), pitch: lerpAngle(o[5], q[5], k), roll: lerpAngle(o[6], q[6], k),
        alive: q[7] === true || q[7] === 1, flags: q[8], color: colorOf(q[0], i) };
      if (it.alive) {
        var lp = lastPos[it.id] = lastPos[it.id] || new THREE.Vector3();
        lp.set(it.x, it.y, it.z);
        lp.yaw = it.yaw;
      }
      return it;
    });
    world.updatePlanes(list);
    var scale = follow ? 1 : BIG;
    list.forEach(function (q) { world.planeObject(q.id).scale.setScalar(scale); });

    // Bales: sense id, interpolem per índex només si el nombre no canvia
    var ob = prev && prev.b.length === cur.b.length ? prev.b : cur.b;
    world.updateBullets(cur.b.map(function (b, i) {
      return [ob[i][0] + (b[0] - ob[i][0]) * k, ob[i][1] + (b[1] - ob[i][1]) * k, ob[i][2] + (b[2] - ob[i][2]) * k];
    }));
    world.updateRings(cur.r);
    world.updateStorm(cur.z || null);
    world.updateZone(cur.h || null);
    // Rei del cel: qui és dins el cilindre (y de cy-25 a cy+25); si canvia, es repinta el marcador
    var h = cur.h, nk = {};
    if (h) list.forEach(function (q) {
      if (q.alive && (q.x - h[0]) * (q.x - h[0]) + (q.z - h[2]) * (q.z - h[2]) < h[3] * h[3] && Math.abs(q.y - h[1]) <= 25) nk[q.id] = true;
    });
    if (Object.keys(nk).join() !== Object.keys(kings).join()) { kings = nk; renderScore(); }
    updateDirector(now, list);
    drawBooms(now);
    updateCamera(now);
    world.render();
    drawTags(list, scale);
  }

  // Rètol central: compte enrere local (3 s) o resultat de la ronda
  var lastBeep = 0; // últim número del compte enrere que ha sonat
  function updateBanner(now) {
    var text = '';
    if (cur && cur.s === 'countdown') {
      var n = Math.max(1, 3 - Math.floor((now - countdownAt) / 1000));
      text = String(n);
      if (n !== lastBeep) { lastBeep = n; tone(440, 0.12, 'square', 0.1); }
    } else {
      lastBeep = 0;
      if (roundMsg && now < roundMsg.until) text = roundMsg.text;
    }
    if ($('banner').textContent !== text) $('banner').textContent = text;
  }

  // --- So amb Web Audio (sense fitxers) ---
  var ac = null, muted = false;
  try { muted = localStorage.getItem('ac_muted') === '1'; } catch (e) {}
  function audio() {
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
    } catch (e) {}
  }
  function canPlay() { return !muted && ac && ac.state === 'running'; }
  // Nota simple que s'apaga; delay en segons
  function tone(freq, dur, type, vol, delay) {
    if (!canPlay()) return null;
    var t = ac.currentTime + (delay || 0), o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + dur);
    return o;
  }
  // Tret: nota curta que baixa de to
  function shot() {
    var o = tone(900, 0.07, 'square', 0.04);
    if (o) o.frequency.exponentialRampToValueAtTime(200, ac.currentTime + 0.07);
  }
  // Soroll blanc filtrat (explosió i foc)
  function noise(dur, freq, vol) {
    if (!canPlay()) return;
    var len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    var src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = buf;
    f.type = 'lowpass';
    f.frequency.value = freq;
    g.gain.value = vol;
    src.connect(f).connect(g).connect(ac.destination);
    src.start();
  }
  function explosion() { noise(0.8, 700, 0.35); }
  function whoosh() { noise(0.4, 1800, 0.12); }
  function powerUp() { [660, 880, 1320].forEach(function (n, i) { tone(n, 0.12, 'triangle', 0.1, i * 0.07); }); }
  function fanfare(notes) { notes.forEach(function (n, i) { tone(n, 0.22, 'triangle', 0.12, i * 0.14); }); }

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
    try { localStorage.setItem('ac_muted', muted ? '1' : '0'); } catch (e) {}
    audio();
    paintMute();
  };
  paintMute();

  addEventListener('resize', function () { if (world) world.resize(); });
  renderLobby([]);
  requestAnimationFrame(frame);

  // --- Mode ?fake=1: dades falses en local (TERRAIN.generate), pels mateixos handlers. ?fake=1&go=1 comença sol ---
  function fakeSocket() {
    var h = {}, timer = null, seed = Math.floor(Math.random() * 1e6);
    var fp = ['Anna', 'Biel', 'Carla', 'Dani'].map(function (n, i) {
      return { id: 'p' + (i + 1), name: n, color: AC_COLORS.planes[i], score: 0, connected: true };
    });
    function fire(name, data) { if (h[name]) h[name](data); }
    var fakeMode = (location.search.match(/[?&]mode=(\w+)/) || [])[1] || 'classica';
    var wantBiome = (location.search.match(/[?&]biome=(\w+)/) || [])[1];
    function lobby() { fire('lobby', { players: fp.map(function (p) { return Object.assign({}, p); }), mode: fakeMode }); }
    var r1 = function (v) { return Math.round(v * 10) / 10; }, r2 = function (v) { return Math.round(v * 100) / 100; };

    // Una ronda: countdown 3 s, playing 12 s, round_end 3 s
    function round() {
      clearInterval(timer);
      var s0 = seed++, t = window.TERRAIN ? TERRAIN.generate(s0) : { biome: 'cendra', bridges: [] };
      // ?biome=X: busca una llavor d'aquest bioma (màx. 500 intents)
      for (var tries = 0; wantBiome && window.TERRAIN && t.biome !== wantBiome && tries < 500; tries++) t = TERRAIN.generate(s0 = seed++);
      fire('map', { seed: s0, biome: t.biome, size: 400, res: 64, bridges: t.bridges, rings: [] });
      var t0 = performance.now(), ended = false, next = 0, sec = 0;
      var winner = Math.random() < 0.15 ? null : fp[Math.floor(Math.random() * 2)].id;
      // Guió de la ronda falsa (segons de joc): foc, extintor, escut, pont, baixes
      var script = [
        [1, { t: 'burn', victim: 'p3', by: 'p1' }],
        [2, { t: 'burn', victim: 'p2', by: 'p4' }],
        [3, { t: 'pickup', id: 'p1', type: 'escut' }],
        [4, { t: 'bridge', id: 'p4', type: 'turbo' }],
        [5, { t: 'kill', victim: 'p3', by: 'p1' }],
        [6, { t: 'hit', victim: 'p1', by: 'p4', shield: true }],
        [8, { t: 'crash', victim: 'p4', cause: 'terra' }],
        [8.5, { t: 'extinguished', id: 'p2' }]
      ];
      var ringsAt = function (tp) {
        var r = [['r2', 120, 70, 300, 'turbo'], ['r3', 290, 55, 150, 'triple'], ['r4', 300, 80, 290, 'extintor']];
        if (tp < 3) r.push(['r1', 200, 60, 90, 'escut']);
        return r.map(function (x, i) { return [x[0], x[1], r1(x[2] + Math.sin(tp * 2 + i) * 2), x[3], x[4]]; });
      };
      // Avió i en vol circular: radi, altura i sentit propis
      function at(i, tp) {
        var r = 70 + i * 30, ph = i * 1.6 + tp * 40 / r;
        return { x: 200 + Math.cos(ph) * r, y: 45 + i * 12 + Math.sin(tp + i) * 4, z: 200 + Math.sin(ph) * r, yaw: ph + Math.PI / 2, pitch: Math.cos(tp + i) * 0.1 };
      }
      timer = setInterval(function () {
        var tt = (performance.now() - t0) / 1000, tp = Math.max(0, tt - 3);
        var s = tt < 3 ? 'countdown' : tt < 15 ? 'playing' : 'round_end';
        var b = [], k = [];
        var p = fp.map(function (pl, i) {
          var a = at(i, tp), alive = 1, flags = tp < 3 ? 32 : 0;
          if (i === 2 && tp > 5) alive = 0;
          if (i === 3 && tp > 8) alive = 0;
          if (s === 'round_end' && pl.id !== winner) alive = 0;
          if (i === 2 && tp > 1) flags |= 1;                     // crema fins que cau
          if (i === 1 && tp > 2 && tp < 8.5) flags |= 1;         // crema...
          if (i === 1 && tp > 6 && tp < 8.5) flags |= 16;        // ...i l'apaga
          if (i === 0 && tp > 3) flags |= 2;                     // escut de l'anell
          if (i === 3 && tp > 4 && tp < 7) flags |= 4;           // turbo del pont
          // Ràfega curta cada segon
          var age = (tp + i * 0.25) % 1;
          if (alive && s === 'playing' && age < 0.4) {
            var d = 4 + 160 * age, cp = Math.cos(a.pitch);
            b.push([r1(a.x + cp * Math.cos(a.yaw) * d), r1(a.y + Math.sin(a.pitch) * d), r1(a.z + cp * Math.sin(a.yaw) * d)]);
          }
          return [pl.id, r1(a.x), r1(a.y), r1(a.z), r2(a.yaw), r2(a.pitch), 0.6, alive, flags, 2];
        });
        while (s === 'playing' && next < script.length && tp > script[next][0]) {
          var ev = script[next++][1];
          if (ev.t === 'kill' || ev.t === 'crash') k.push([ev.by || null, ev.victim]);
          fire('event', ev);
        }
        // Tempesta des dels 2 s: es tanca de radi 220 a 60
        var rei = fakeMode === 'rei';
        var z = tp > 2 && !rei ? [200, 200, r1(Math.max(60, 220 - (tp - 2) * 15))] : null;
        // Rei: la zona segueix Anna (és dins) i suma 1 punt per segon
        var a0 = at(0, tp), sc = null;
        if (rei && s === 'playing' && Math.floor(tp) > sec) { sec = Math.floor(tp); fp[0].score++; sc = {}; fp.forEach(function (pl) { sc[pl.id] = pl.score; }); }
        fire('state', { t: Math.round(tt * 1000), s: s, p: p, b: b, r: s === 'playing' ? ringsAt(tp) : [], z: z, k: k, sc: sc || undefined,
          h: rei ? [r1(a0.x), 65, r1(a0.z), 30] : null });
        if (s === 'round_end' && !ended) {
          ended = true;
          var w = fp.find(function (pl) { return pl.id === winner; });
          if (w) w.score++;
          var scores = {};
          fp.forEach(function (pl) { scores[pl.id] = pl.score; });
          fire('round:end', { winner: winner, scores: scores, team: fakeMode === 'equips' && winner ? (winner === 'p1' ? 'A' : 'B') : null });
          setTimeout(function () {
            lobby();
            if (w && w.score >= 5) { clearInterval(timer); fire('game:end', { winner: w.id, scores: scores }); }
            else round();
          }, 3000);
        }
      }, 1000 / 30);
    }

    setTimeout(function () {
      fire('connect');
      fire('room:created', { code: 'FAKE' });
      lobby();
      if (/[?&]go=1/.test(location.search)) round();
    }, 0);

    return {
      on: function (name, fn) { h[name] = fn; },
      emit: function (name) {
        if (name === 'game:start') round();
        if (name === 'game:restart') { fp.forEach(function (p) { p.score = 0; }); lobby(); round(); }
      }
    };
  }
})();
