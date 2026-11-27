// Ales de Cendra · cabina del mòbil (onada 1): entrada, espera, vista 3D en 1a persona, rètols i ?fake=1
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var QS = new URLSearchParams(location.search);
  var FAKE = QS.get('fake') === '1';
  var C = window.ACControls;
  // ?fake=1: sense servidor; l'input enviat el llegeix la simulació local (startFake)
  var fakeIn = { yaw: 0, pitch: 0, fire: false, ext: false };
  var socket = FAKE ? { on: function () {}, emit: function (ev, d) { if (ev === 'input') fakeIn = d; } } : io('/ales');
  C.start(function (d) { socket.emit('input', d); });

  var me = { id: null, color: null, code: '', name: '', joined: false };
  var ERRORS = { no_room: 'Aquesta sala no existeix', full: 'Sala plena', name_taken: 'Aquest nom ja juga' };
  var roster = {}, scores = {}; // id -> {name, color}, id -> punts
  var playing = false;

  // Mostra només una secció; fora del formulari, gestos bloquejats
  function show(id) {
    ['join', 'wait', 'game'].forEach(function (s) { $(s).hidden = s !== id; });
    playing = id === 'game';
    document.documentElement.classList.toggle('locked', id !== 'join');
    C.setActive(playing);
    if (playing && world) world.resize();
  }

  // ---- Entrada ----
  var codeIn = $('code'), nameIn = $('name'), btn = $('joinBtn'), errEl = $('error');
  function cleanCode(v) { return (v || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); }
  codeIn.addEventListener('input', function () { codeIn.value = cleanCode(codeIn.value); });
  codeIn.value = cleanCode(QS.get('code'));
  try { nameIn.value = localStorage.getItem('ales:nom') || ''; } catch (e) {} // clau pròpia: Tankada comparteix l'origen

  function join() { socket.emit('player:join', { code: me.code, name: me.name }); }
  var retryUntil = 0, retryTimer = null;

  $('joinForm').addEventListener('submit', function (e) {
    e.preventDefault();
    me.code = cleanCode(codeIn.value);
    me.name = nameIn.value.trim().slice(0, 12);
    if (me.code.length !== 4) { errEl.textContent = 'Escriu el codi de 4 lletres'; return; }
    if (!me.name) { errEl.textContent = 'Escriu el teu nom'; return; }
    C.onPlayClick(); // mateix clic: pantalla completa i permís del giroscopi (iOS)
    try { localStorage.setItem('ales:nom', me.name); } catch (e2) {}
    errEl.textContent = '';
    btn.disabled = true;
    retryUntil = 0; clearTimeout(retryTimer); // entrada manual: name_taken es mostra de seguida
    join();
  });

  function setMe(id, color) {
    me.id = id; me.color = color; me.joined = true;
    document.documentElement.style.setProperty('--me', color);
    $('waitName').textContent = $('hudName').textContent = me.name;
  }

  socket.on('join:ok', function (d) {
    retryUntil = 0;
    btn.disabled = false;
    setMe(d.id, d.color);
    C.resync();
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

  // Socket reconnectat: torna a entrar amb el mateix codi i nom
  socket.on('connect', function () {
    if (!me.joined) return;
    retryUntil = Date.now() + 20000;
    clearTimeout(retryTimer);
    join();
  });

  function setScores(sc) {
    if (!sc) return;
    for (var id in sc) scores[id] = sc[id];
    $('waitScore').textContent = $('hudScore').textContent = scores[me.id] || 0;
  }

  socket.on('lobby', function (d) {
    var players = (d && d.players) || [], list = $('players'), sc = {};
    list.textContent = '';
    players.forEach(function (p) {
      roster[p.id] = p; sc[p.id] = p.score;
      var li = document.createElement('li'), dot = document.createElement('i');
      dot.style.background = p.color;
      li.appendChild(dot);
      li.appendChild(document.createTextNode(p.name)); // textNode: el nom no s'interpreta com a HTML
      if (!p.connected) li.className = 'off';
      list.appendChild(li);
    });
    setScores(sc);
  });

  // ---- Estat del joc ----
  var prev = null, cur = null, curAt = 0, gap = 33; // dos últims state per interpolar
  var lastS = null, cdStart = 0, banner = '', map = null;

  socket.on('state', onState);
  function onState(d) {
    if (!me.joined || !d) return;
    var view = d.s !== 'lobby' ? 'game' : 'wait'; // qui espera també veu la cabina (amb rètol)
    if ($(view).hidden) show(view);
    if (d.s === 'lobby') $('waitMsg').textContent = 'Espera que comenci la partida';
    if (d.s === 'countdown' && lastS !== 'countdown') { cdStart = Date.now(); banner = ''; }
    lastS = d.s;
    setScores(d.sc);
    var now = Date.now();
    if (cur) gap = Math.min(200, Math.max(10, now - curAt));
    prev = cur; cur = d; curAt = now;
  }

  socket.on('map', onMap);
  function onMap(m) {
    if (!m) return;
    map = m;
    prev = cur = null; // ronda nova: no interpolem des de les posicions velles
    deadAt = null;
    if (world) world.setMap(m);
  }

  function nameOf(id) { return (roster[id] && roster[id].name) || 'Algú'; }
  function vibrate(p) { if (navigator.vibrate) try { navigator.vibrate(p); } catch (e) {} }

  socket.on('event', function (ev) {
    if (!ev || !me.joined) return;
    if ((ev.t === 'kill' || ev.t === 'crash') && ev.victim === me.id) vibrate([200, 100, 200]);
    else if (ev.t === 'hit' && ev.victim === me.id) vibrate(120);
    else if (ev.t === 'hit' && ev.by === me.id) vibrate(40);
  });
  socket.on('round:end', function (d) {
    d = d || {};
    setScores(d.scores);
    banner = d.winner == null ? 'Empat' : d.winner === me.id ? 'Guanyes la ronda!' : nameOf(d.winner) + ' guanya la ronda';
  });
  socket.on('game:end', function (d) {
    d = d || {};
    setScores(d.scores);
    banner = d.winner == null ? 'Final: empat' : d.winner === me.id ? 'Has guanyat!' : nameOf(d.winner) + ' guanya la partida';
  });

  // ---- Vista 3D ----
  var world = null;
  try { if (window.ACScene && window.THREE) world = ACScene.create($('gl'), {}); } catch (e) { console.warn(e); world = null; }
  var rig = world && new THREE.Object3D(); // pose del meu avió (sense malla)
  var EYE = world && new THREE.Vector3(1.5, 0.9, 0); // ull: una mica davant i per sobre del centre
  var Q_CAM = world && new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2); // -z de la càmera -> +x de l'avió
  var deadAt = null;
  window.addEventListener('resize', function () { if (world) world.resize(); });

  function rowOf(st, id) {
    var p = (st && st.p) || [];
    for (var i = 0; i < p.length; i++) if (p[i][0] === id) return p[i];
    return null;
  }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function lerpAngle(a, b, k) { return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k; }
  function colorOf(id) { return (roster[id] && roster[id].color) || '#cccccc'; }

  // Files del state interpolades: [id,x,y,z,yaw,pitch,roll,alive,flags,ext]
  function planesAt(k) {
    return (cur.p || []).map(function (p) {
      var o = rowOf(prev, p[0]) || p;
      return { id: p[0], x: lerp(o[1], p[1], k), y: lerp(o[2], p[2], k), z: lerp(o[3], p[3], k),
        yaw: lerpAngle(o[4], p[4], k), pitch: lerp(o[5], p[5], k), roll: lerp(o[6], p[6], k),
        alive: Number(p[7]) === 1, flags: p[8] | 0, ext: p[9] | 0, color: colorOf(p[0]) };
    });
  }
  // Bales: sense id, s'interpolen només si el nombre no ha canviat
  function bulletsAt(k) {
    var b = cur.b || [], pb = prev && prev.b && prev.b.length === b.length ? prev.b : null;
    return b.map(function (q, i) { return pb ? [lerp(pb[i][0], q[0], k), lerp(pb[i][1], q[1], k), lerp(pb[i][2], q[2], k)] : q; });
  }

  function frame() {
    requestAnimationFrame(frame);
    if (!playing || !cur) return;
    var k = Math.min(1, (Date.now() - curAt) / gap), planes = planesAt(k), mine = null;
    for (var i = 0; i < planes.length; i++) if (planes[i].id === me.id) mine = planes[i];

    // Rètols i HUD
    var msg = '', num = false, warn = '';
    if (cur.s === 'round_end' || cur.s === 'game_over') msg = banner;
    else if (!mine) msg = 'Espera la propera ronda';
    else if (cur.s === 'countdown') { msg = String(Math.max(1, 3 - Math.floor((Date.now() - cdStart) / 1000))); num = true; }
    else if (!mine.alive) msg = 'Abatut';
    if (mine && mine.alive) warn = mine.flags & 16 ? 'Apagant el foc...' : mine.flags & 1 ? 'Cremes! Prem EXTINTOR' : '';
    if ($('msg').textContent !== msg) $('msg').textContent = msg;
    $('msg').classList.toggle('num', num);
    if ($('warn').textContent !== warn) $('warn').textContent = warn;
    var ext = mine ? mine.ext : 0;
    if ($('extN').textContent !== String(ext)) $('extN').textContent = ext;
    $('ext').classList.toggle('empty', !ext);
    var flying = !!(mine && mine.alive);
    $('game').classList.toggle('out', !flying);
    $('gl').classList.toggle('dead', !!mine && !mine.alive);

    if (!world) { if (!msg) $('msg').textContent = 'Aquest mòbil no pot mostrar 3D'; return; }
    world.updatePlanes(planes);
    world.updateBullets(bulletsAt(k));
    world.updateRings(cur.r || []);
    placeCamera(mine);
    world.render();
  }

  function placeCamera(mine) {
    var cam = world.camera;
    if (mine && mine.alive) {
      // Cabina: pose del meu avió (amb roll, l'horitzó s'inclina) i la meva malla amagada
      deadAt = null;
      ACPlane.setPose(rig, mine.x, mine.y, mine.z, mine.yaw, mine.pitch, mine.roll);
      rig.updateMatrixWorld();
      cam.position.copy(rig.localToWorld(EYE.clone()));
      cam.quaternion.copy(rig.quaternion).multiply(Q_CAM);
      var obj = world.planeObject(me.id);
      if (obj) obj.visible = false;
    } else if (mine) {
      // Abatut: mira des de dalt el lloc on ha caigut (onada 2: seguir l'assassí)
      if (!deadAt) deadAt = { x: mine.x, y: mine.y, z: mine.z };
      cam.position.set(deadAt.x - 25, deadAt.y + 45, deadAt.z);
      cam.lookAt(deadAt.x, deadAt.y, deadAt.z);
    } else {
      // Sense avió (espera): vista general del món
      cam.position.set(200, 170, 470);
      cam.lookAt(200, 0, 200);
    }
  }
  requestAnimationFrame(frame);

  // ---- ?fake=1[&seed=N]: terreny local, el meu avió amb els controls i 2 enemics en cercles ----
  if (FAKE) startFake();
  function startFake() {
    var T = window.TERRAIN, cols = window.AC_COLORS.planes;
    var seed = Number(QS.get('seed')) || Math.floor(Math.random() * 1e6);
    var t = T.generate(seed);
    me.name = 'Tu';
    setMe('me', cols[0]);
    [['me', 'Tu'], ['e1', 'Ona'], ['e2', 'Pau']].forEach(function (a, i) { roster[a[0]] = { id: a[0], name: a[1], color: cols[i] }; });
    onMap({ seed: seed, biome: t.biome, size: 400, res: 64, bridges: t.bridges, rings: [] });

    var D = Math.PI / 180, dt = 1 / 30, start = Date.now();
    var p = { x: 320, y: 60, z: 200, yaw: 90 * D, pitch: 0, roll: 0, ext: 2 }; // al cercle de radi 120, en tangent
    var bullets = [], cool = 0, lastExt = false, extT = 0;
    var clamp = function (v, a) { return Math.max(-a, Math.min(a, v)); };
    var adiff = function (a, b) { return Math.atan2(Math.sin(a - b), Math.cos(a - b)); };

    setInterval(function () {
      var el = (Date.now() - start) / 1000, s = el < 3 ? 'countdown' : 'playing';
      if (s === 'playing') {
        var spd = extT > 0 ? 16 : 40;
        p.yaw += fakeIn.yaw * 90 * D * dt;
        p.pitch += clamp(fakeIn.pitch * 45 * D - p.pitch, 60 * D * dt); // sense entrada torna a 0
        p.roll = fakeIn.yaw * 40 * D;
        if (p.x < 20 || p.x > 380 || p.z < 20 || p.z > 380) p.yaw += clamp(adiff(Math.atan2(200 - p.z, 200 - p.x), p.yaw), 90 * D * dt); // vores
        var dx = Math.cos(p.pitch) * Math.cos(p.yaw), dy = Math.sin(p.pitch), dz = Math.cos(p.pitch) * Math.sin(p.yaw);
        p.x += dx * spd * dt; p.y += dy * spd * dt; p.z += dz * spd * dt;
        p.y = Math.min(120, Math.max(T.heightAt(t, p.x, p.z) + 4, p.y)); // al fake no es xoca
        if ((cool -= dt) <= 0 && fakeIn.fire && extT <= 0) {
          cool = 0.2;
          bullets.push({ x: p.x + dx * 4, y: p.y + dy * 4, z: p.z + dz * 4, vx: dx * 160, vy: dy * 160, vz: dz * 160, life: 1.5 });
        }
        if (fakeIn.ext && !lastExt && p.ext > 0 && extT <= 0) { p.ext--; extT = 2.5; }
        lastExt = fakeIn.ext; extT -= dt;
        bullets = bullets.filter(function (b) { b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; return (b.life -= dt) > 0; });
      }
      var rows = [['me', p.x, p.y, p.z, p.yaw, p.pitch, p.roll, 1, extT > 0 ? 16 : 0, p.ext]];
      ['e1', 'e2'].forEach(function (id, i) {
        var a = el * 0.35 + i * Math.PI, r = 90 + i * 30;
        rows.push([id, 200 + Math.cos(a) * r, 60 + i * 15, 200 + Math.sin(a) * r, a + Math.PI / 2, 0, 0.5, 1, 0, 2]);
      });
      onState({ t: Date.now(), s: s, p: rows, b: bullets.map(function (b) { return [b.x, b.y, b.z]; }), r: [], z: null, k: [] });
    }, 1000 / 30);
  }
})();
