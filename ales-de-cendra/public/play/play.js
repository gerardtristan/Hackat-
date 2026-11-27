// Ales de Cendra · cabina del mòbil: entrada, espera, vista 3D en 1a persona, HUD, càmera de l'assassí i ?fake=1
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
  var PU = { escut: 'Escut!', turbo: 'Turbo!', triple: 'Tret triple!', extintor: '+1 extintor' };
  var roster = {}, scores = {}; // id -> {name, color}, id -> punts
  var mode = 'classica', teamOf = {}; // mode del lobby; equips: A = posicions parelles, B = senars
  var playing = false;
  // So (sound.js); si no hi és, cap so i cap error
  var S = window.ACSound || { unlock: function () {}, muted: function () { return true; }, setMuted: function () {},
    shot: function () {}, hit: function () {}, boom: function () {}, pickup: function () {}, alarm: function () {}, engine: function () {} };

  // Elements del HUD en memòria i escriptures només quan el valor canvia (sense reflow cada frame)
  var E = {}, last = {};
  ['msg', 'warn', 'extN', 'ext', 'game', 'gl', 'terra', 'burn', 'altY', 'altG', 'strip', 'board', 'toast', 'pu2', 'pu4', 'pu8', 'arrows', 'team', 'zone', 'goal', 'mute']
    .forEach(function (id) { E[id] = $(id); });
  function text(id, v) { v = String(v); if (last[id] !== v) { last[id] = v; E[id].textContent = v; } }
  function cls(id, c, on) { var k = id + '.' + c; if (last[k] !== on) { last[k] = on; E[id].classList.toggle(c, on); } }
  function hide(id, h) { var k = id + '.h'; if (last[k] !== h) { last[k] = h; E[id].hidden = h; } }

  var toastTimer = null;
  function toast(msg) {
    E.toast.textContent = msg; E.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { E.toast.hidden = true; }, 2000);
  }
  C.notice = toast;

  // Silenci (recordat a localStorage); qualsevol toc reprèn l'àudio si el navegador l'ha aturat
  function muteLabel() { E.mute.textContent = S.muted() ? 'MUT' : 'SO'; }
  muteLabel();
  C.onButton = function (c) { if (c === 'mute') { S.unlock(); S.setMuted(!S.muted()); muteLabel(); } };
  ['touchend', 'mousedown'].forEach(function (t) { document.addEventListener(t, S.unlock); });

  // Mostra només una secció; fora del formulari, gestos bloquejats
  function show(id) {
    ['join', 'wait', 'game'].forEach(function (s) { $(s).hidden = s !== id; });
    playing = id === 'game';
    document.documentElement.classList.toggle('locked', id !== 'join');
    C.setActive(playing);
    if (!playing) S.engine(false, false);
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
    C.onPlayClick(); // mateix clic: pantalla completa, permís del giroscopi (iOS) i calibratge
    S.unlock(); // AudioContext dins del clic (iOS)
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

  // Marcador petit (només es refà quan canvien punts o jugadors)
  function renderBoard() {
    var ids = Object.keys(roster).sort(function (a, b) { return (scores[b] || 0) - (scores[a] || 0); });
    E.board.textContent = '';
    ids.forEach(function (id) {
      var li = document.createElement('li'), dot = document.createElement('i'), b = document.createElement('b');
      dot.style.background = roster[id].color;
      b.textContent = scores[id] || 0;
      li.appendChild(dot);
      li.appendChild(document.createTextNode(roster[id].name)); // textNode: el nom no s'interpreta com a HTML
      li.appendChild(b);
      E.board.appendChild(li);
    });
  }
  function setScores(sc) {
    if (!sc) return;
    for (var id in sc) scores[id] = sc[id];
    $('waitScore').textContent = $('hudScore').textContent = scores[me.id] || 0;
    renderBoard();
  }

  socket.on('lobby', function (d) {
    var players = (d && d.players) || [], list = $('players'), sc = {};
    list.textContent = '';
    roster = {}; teamOf = {};
    mode = (d && d.mode) || 'classica';
    players.forEach(function (p, i) {
      roster[p.id] = p; sc[p.id] = p.score;
      teamOf[p.id] = i % 2 ? 'B' : 'A';
      var li = document.createElement('li'), dot = document.createElement('i');
      dot.style.background = p.color;
      li.appendChild(dot);
      li.appendChild(document.createTextNode(p.name));
      if (!p.connected) li.className = 'off';
      list.appendChild(li);
    });
    setScores(sc);
    modeHud();
  });

  // Franja de dalt segons el mode: equip (A/B) i objectiu de punts del rei
  function modeHud() {
    var t = mode === 'equips' && teamOf[me.id];
    E.team.hidden = !t;
    E.team.textContent = t ? 'EQUIP ' + t : '';
    E.goal.textContent = mode === 'rei' ? '/30' : '';
  }
  var MODE_SIGN = { caos: 'CAOS', rei: "Rei del cel: queda't a la zona", equips: '' };

  // ---- Estat del joc ----
  var prev = null, cur = null, curAt = 0, gap = 33; // dos últims state per interpolar
  var lastS = null, cdStart = 0, banner = '', terr = null, killer = null, deadAt = null, chasing = false;

  socket.on('state', onState);
  function onState(d) {
    if (!me.joined || !d) return;
    var view = d.s !== 'lobby' ? 'game' : 'wait'; // qui espera també veu la cabina (amb rètol)
    if ($(view).hidden) show(view);
    if (d.s === 'lobby') $('waitMsg').textContent = 'Espera que comenci la partida';
    if (d.s === 'countdown' && lastS !== 'countdown') {
      cdStart = Date.now(); banner = '';
      var sign = mode === 'equips' && teamOf[me.id] ? 'Equip ' + teamOf[me.id] : MODE_SIGN[mode];
      if (sign) toast(sign);
    }
    lastS = d.s;
    setScores(d.sc);
    var now = Date.now();
    if (cur) gap = Math.min(200, Math.max(10, now - curAt));
    prev = cur; cur = d; curAt = now;
  }

  socket.on('map', onMap);
  function onMap(m) {
    if (!m) return;
    prev = cur = null; // ronda nova: no interpolem des de les posicions velles
    deadAt = null; killer = null; chasing = false;
    if (world) world.setMap(m);
    terr = window.TERRAIN ? (world && world.terrain) || TERRAIN.generate(m.seed) : null;
  }

  function nameOf(id) { return (roster[id] && roster[id].name) || 'Algú'; }
  function vibrate(p) { if (navigator.vibrate) try { navigator.vibrate(p); } catch (e) {} }

  socket.on('event', onEvent);
  function onEvent(ev) {
    if (!ev || !me.joined) return;
    var mine = ev.victim === me.id;
    // Sons
    if (ev.t === 'hit' && (mine || ev.by === me.id)) S.hit();
    else if (ev.t === 'kill' || ev.t === 'crash') S.boom(mine || ev.by === me.id ? 1 : 0.3);
    else if (ev.t === 'burn' && mine) S.alarm();
    else if ((ev.t === 'pickup' || ev.t === 'bridge') && ev.id === me.id) S.pickup();
    // Avisos i vibració
    if (ev.t === 'hit' && mine && ev.shield) { toast("L'escut t'ha salvat"); vibrate(60); }
    else if (ev.t === 'kill' && mine) { killer = ev.by == null ? null : ev.by; vibrate([200, 100, 200]); }
    else if (ev.t === 'crash' && mine) vibrate([200, 100, 200]);
    else if (ev.t === 'hit' && ev.by === me.id && !mine) vibrate(40); // he encertat
    else if (ev.t === 'burn' && mine) { vibrate(150); toast('Crema! Prem EXTINTOR'); }
    else if (ev.t === 'kill' && ev.by === me.id) toast('Has tombat ' + nameOf(ev.victim));
    else if ((ev.t === 'pickup' || ev.t === 'bridge') && ev.id === me.id) toast(PU[ev.type] || 'Millora!');
    else if (ev.t === 'extinguished' && ev.id === me.id) toast('Foc apagat');
  }
  socket.on('round:end', function (d) {
    d = d || {};
    setScores(d.scores);
    banner = d.team ? "Guanya l'equip " + d.team : d.winner == null ? 'Empat' : d.winner === me.id ? 'Guanyes la ronda!' : nameOf(d.winner) + ' guanya la ronda';
  });
  socket.on('game:end', function (d) {
    d = d || {};
    setScores(d.scores);
    banner = d.team ? "Guanya l'equip " + d.team + '!' : d.winner == null ? 'Final: empat' : d.winner === me.id ? 'Has guanyat!' : nameOf(d.winner) + ' guanya la partida';
  });

  // ---- Vista 3D ----
  var world = null;
  try { if (window.ACScene && window.THREE) world = ACScene.create($('gl'), {}); } catch (e) { console.warn(e); world = null; }
  var rig = world && new THREE.Object3D(); // pose del meu avió (sense malla)
  var EYE = world && new THREE.Vector3(1.5, 0.9, 0); // ull: una mica davant i per sobre del centre
  var Q_CAM = world && new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2); // -z de la càmera -> +x de l'avió
  var V = world && new THREE.Vector3();
  window.addEventListener('resize', function () { if (world) world.resize(); });

  // Brúixola: N = -z del món (amunt a la vista zenital de la pantalla), E = +x (yaw 0). Rumb = yaw + 90°
  var PX = 2; // píxels per grau
  (function () {
    var D = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
    for (var d = -180; d <= 540; d += 45) {
      var s = document.createElement('span');
      s.textContent = D[((d / 45) % 8 + 8) % 8];
      if (d % 90 === 0) s.className = 'c';
      s.style.left = d * PX + 'px';
      E.strip.appendChild(s);
    }
    var RC = (window.AC_COLORS && AC_COLORS.rings) || {};
    E.pu2.style.background = RC.escut || '#66e0ff';
    E.pu4.style.background = RC.turbo || '#ff9a2a';
    E.pu8.style.background = RC.triple || '#ff3b3b';
  })();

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

  // Rendiment: ?fps=1 mostra el comptador; si la mitjana baixa de 28 fps durant 3 s,
  // pixelRatio 1,5 -> 1,2 -> 1 i després boira més a prop (fog.far 250; camera.far es queda: el cel hi penja)
  var FPS = QS.get('fps') === '1', fpsEl = null, ticks = [], lowSince = 0, lastT = 0, shownT = 0, since = 0;
  if (FPS) {
    fpsEl = document.createElement('div');
    fpsEl.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9;font:600 12px Inter,sans-serif;color:#ffcc33;text-shadow:0 1px 2px #000;pointer-events:none';
    document.body.appendChild(fpsEl);
  }
  function perf(now) {
    var dt = now - lastT; lastT = now;
    if (dt > 250) { ticks = []; lowSince = 0; since = now; return; } // pausa o pestanya amagada: no compta
    ticks.push(now);
    while (ticks[0] < now - 1000) ticks.shift();
    var fps = ticks.length, full = now - since > 1000; // finestra d'1 s plena (també a fps molt baixos)
    if (fpsEl && now - shownT > 500) { shownT = now; fpsEl.textContent = fps + ' fps · ' + world.renderer.getPixelRatio() + 'x · boira ' + (world.scene.fog ? world.scene.fog.far : '-'); }
    if (!full) return;
    if (fps >= 28) { lowSince = 0; return; }
    if (!lowSince) lowSince = now;
    else if (now - lowSince > 3000) { degrade(); lowSince = 0; ticks = []; since = now; }
  }
  function degrade() {
    var r = world.renderer, pr = r.getPixelRatio();
    if (pr > 1.21) { r.setPixelRatio(1.2); world.resize(); }
    else if (pr > 1) { r.setPixelRatio(1); world.resize(); }
    else if (world.scene.fog && world.scene.fog.far > 250) world.scene.fog.far = 250;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!playing || !cur) return;
    var k = Math.min(1, (Date.now() - curAt) / gap), planes = planesAt(k), byId = {};
    planes.forEach(function (p) { byId[p.id] = p; });
    var mine = byId[me.id] || null, flying = !!(mine && mine.alive), f = flying ? mine.flags : 0;

    // Rètols
    var msg = '', warn = '';
    if (cur.s === 'round_end' || cur.s === 'game_over') msg = banner;
    else if (!mine) msg = 'Espera la propera ronda';
    else if (cur.s === 'countdown') msg = String(Math.max(1, 3 - Math.floor((Date.now() - cdStart) / 1000)));
    else if (!mine.alive) msg = killer != null ? 'Abatut per ' + nameOf(killer) : 'Abatut';
    if (f & 16) warn = 'Apagant...'; else if (f & 1) warn = mine.ext ? 'Prem EXTINTOR' : 'Sense extintor!';
    text('msg', msg);
    cls('msg', 'num', !!mine && cur.s === 'countdown');
    text('warn', warn);
    cls('burn', 'on', !!(f & 1));
    hide('pu2', !(f & 2)); hide('pu4', !(f & 4)); hide('pu8', !(f & 8));
    var ext = mine ? mine.ext : 0;
    text('extN', ext);
    cls('ext', 'empty', !ext);
    cls('game', 'out', !flying);
    cls('gl', 'dead', !!mine && !mine.alive);

    // Brúixola i altímetre
    if (flying) {
      var head = ((mine.yaw * 180 / Math.PI + 90) % 360 + 360) % 360;
      var tx = Math.round(-head * PX);
      if (last.strip !== tx) { last.strip = tx; E.strip.style.transform = 'translateX(' + tx + 'px)'; }
      var agl = terr ? mine.y - TERRAIN.heightAt(terr, mine.x, mine.z) : mine.y;
      text('altY', Math.round(mine.y));
      text('altG', Math.round(agl));
      hide('terra', !(agl < 10 && cur.s === 'playing'));
    } else hide('terra', true);

    // Rei del cel: h = [cx, cy, cz, radi], cilindre de y=40 a y=90 (si no hi és, res)
    var h = Array.isArray(cur.h) ? cur.h : null, inZone = false;
    if (flying && h) {
      var dz = Math.hypot(mine.x - h[0], mine.z - h[2]), lo = h[1] - 25, hi = h[1] + 25;
      inZone = dz < h[3] && mine.y >= lo && mine.y <= hi;
      text('zone', inZone ? 'A la zona!' : 'ZONA ' + Math.round(dz) + ' u' + (mine.y < lo ? ' · puja' : mine.y > hi ? ' · baixa' : ''));
      cls('zone', 'in', inZone);
    }
    hide('zone', !(flying && h));

    // Sons continus: trets mentre es dispara i motor (puja amb el turbo)
    var live = flying && cur.s === 'playing';
    if (live && C.input.fire && !(f & 16) && Date.now() - lastShotT > 200) { lastShotT = Date.now(); S.shot(); }
    S.engine(live, !!(f & 4));

    if (!world) { if (!msg) text('msg', 'Aquest mòbil no pot mostrar 3D'); return; }
    world.updatePlanes(planes);
    world.updateBullets(bulletsAt(k));
    world.updateRings(cur.r || []);
    if (world.updateStorm) world.updateStorm(cur.z || null); // cilindre de la tempesta
    if (world.updateZone) world.updateZone(cur.h || null); // zona del mode rei
    placeCamera(mine, byId);
    // Fletxes: enemics (plenes), companys d'equip (contorn) i la zona del rei
    var targets = [];
    if (flying) {
      planes.forEach(function (p) {
        if (p.id === me.id || !p.alive) return;
        var mate = mode === 'equips' && teamOf[p.id] && teamOf[p.id] === teamOf[me.id];
        targets.push({ x: p.x, y: p.y, z: p.z, color: p.color, kind: mate ? 'mate' : '' });
      });
      if (h && !inZone) targets.push({ x: h[0], y: h[1], z: h[2], color: '#ffcc33', kind: 'zone' });
    }
    drawArrows(targets);
    world.render();
    perf(now || performance.now());
  }

  function placeCamera(mine, byId) {
    var cam = world.camera;
    if (mine && mine.alive) {
      // Cabina: pose del meu avió (amb roll, l'horitzó s'inclina) i la meva malla amagada
      deadAt = null; killer = null; chasing = false;
      ACPlane.setPose(rig, mine.x, mine.y, mine.z, mine.yaw, mine.pitch, mine.roll);
      rig.updateMatrixWorld();
      cam.position.copy(rig.localToWorld(EYE.clone()));
      cam.quaternion.copy(rig.quaternion).multiply(Q_CAM);
      var obj = world.planeObject(me.id);
      if (obj) obj.visible = false;
    } else if (mine) {
      if (!deadAt) deadAt = { x: mine.x, y: mine.y, z: mine.z };
      var kp = killer != null ? byId[killer] : null;
      if (kp && kp.alive) {
        // Abatut per algú: el seguim des de darrere (18 u enrere, 6 u amunt) fins a la ronda següent
        V.set(kp.x - Math.cos(kp.yaw) * 18, kp.y + 6, kp.z - Math.sin(kp.yaw) * 18);
        if (chasing) cam.position.lerp(V, 0.12); else cam.position.copy(V);
        chasing = true;
        cam.lookAt(kp.x, kp.y, kp.z);
      } else {
        // Sense assassí (o ja ha caigut): des de dalt del lloc on he caigut
        chasing = false;
        cam.position.set(deadAt.x - 25, deadAt.y + 45, deadAt.z);
        cam.lookAt(deadAt.x, deadAt.y, deadAt.z);
      }
    } else {
      // Sense avió (espera): vista general del món
      cam.position.set(200, 170, 470);
      cam.lookAt(200, 0, 200);
    }
    cam.updateMatrixWorld(); // per projectar les fletxes amb la càmera d'aquest frame
  }

  // Fletxes a la vora cap als objectius fora de pantalla (només transform, visibility i classe si canvia)
  var pool = [], lastShotT = 0;
  function drawArrows(targets) {
    var W = innerWidth, H = innerHeight, n = 0, M = 34;
    targets.forEach(function (p) {
      V.set(p.x, p.y, p.z).project(world.camera);
      var x = V.x, y = V.y, behind = V.z > 1;
      if (!behind && Math.abs(x) <= 1 && Math.abs(y) <= 1) return; // es veu: sense fletxa
      if (behind) { x = -x; y = -y; }
      var a = Math.atan2(-y, x); // angle a la pantalla (y avall)
      var r = Math.min((W / 2 - M) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - M) / Math.abs(Math.sin(a) || 1e-6));
      var el = pool[n] || (pool[n] = E.arrows.appendChild(document.createElement('i')));
      n++;
      el.style.transform = 'translate(' + (W / 2 + Math.cos(a) * r).toFixed(1) + 'px,' + (H / 2 + Math.sin(a) * r).toFixed(1) + 'px) rotate(' + a.toFixed(2) + 'rad)';
      if (el._c !== p.color) { el._c = p.color; el.style.color = p.color; }
      if (el._k !== p.kind) { el._k = p.kind; el.className = p.kind; }
      if (!el._on) { el._on = true; el.style.visibility = 'visible'; }
    });
    for (var i = n; i < pool.length; i++) if (pool[i]._on) { pool[i]._on = false; pool[i].style.visibility = 'hidden'; }
  }
  requestAnimationFrame(frame);

  // ---- ?fake=1[&seed=N][&mort=1]: terreny local, el meu avió amb els controls i 2 enemics en cercles ----
  // Als 6 s m'encenc (prova del HUD) i amb &mort=1 als 9 s em tomba Ona (prova de la càmera de l'assassí)
  if (FAKE) startFake();
  function startFake() {
    var T = window.TERRAIN, cols = window.AC_COLORS.planes;
    var seed = Number(QS.get('seed')) || Math.floor(Math.random() * 1e6);
    var t = T.generate(seed);
    me.name = 'Tu';
    setMe('me', cols[0]);
    [['me', 'Tu'], ['e1', 'Ona'], ['e2', 'Pau']].forEach(function (a, i) { roster[a[0]] = { id: a[0], name: a[1], color: cols[i] }; });
    setScores({ me: 1, e1: 2, e2: 0 });
    mode = QS.get('mode') || 'classica'; // &mode=equips|rei|caos per provar el HUD dels modes
    teamOf = { me: 'A', e1: 'B', e2: 'A' };
    modeHud();
    show('game');
    onMap({ seed: seed, biome: t.biome, size: 400, res: 64, bridges: t.bridges, rings: [] });

    var D = Math.PI / 180, dt = 1 / 30, start = Date.now();
    var p = { x: 320, y: 60, z: 200, yaw: 90 * D, pitch: 0, roll: 0, ext: 2, alive: 1, burn: 0 }; // cercle de radi 120, en tangent
    var bullets = [], cool = 0, lastExt = false, extT = 0, burned = false, killed = false;
    var clamp = function (v, a) { return Math.max(-a, Math.min(a, v)); };
    var adiff = function (a, b) { return Math.atan2(Math.sin(a - b), Math.cos(a - b)); };

    setInterval(function () {
      var el = (Date.now() - start) / 1000, s = el < 3 ? 'countdown' : 'playing';
      if (s === 'playing' && p.alive) {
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
        if (extT > 0 && extT - dt <= 0 && p.burn) { p.burn = 0; onEvent({ t: 'extinguished', id: 'me' }); }
        lastExt = fakeIn.ext; extT -= dt;
        if (el > 6 && !burned) { burned = true; p.burn = 1; onEvent({ t: 'burn', victim: 'me', by: 'e1' }); }
        if (el > 9 && !killed && QS.get('mort') === '1') { killed = true; p.alive = 0; onEvent({ t: 'kill', victim: 'me', by: 'e1' }); }
      }
      bullets = bullets.filter(function (b) { b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; return (b.life -= dt) > 0; });
      var flags = (p.burn ? 1 : 0) | (extT > 0 ? 16 : 0) | (el > 3 && el < 12 ? 2 : 0);
      var rows = [['me', p.x, p.y, p.z, p.yaw, p.pitch, p.roll, p.alive, flags, p.ext]];
      ['e1', 'e2'].forEach(function (id, i) {
        var a = el * 0.35 + i * Math.PI, r = 90 + i * 30;
        rows.push([id, 200 + Math.cos(a) * r, 60 + i * 15, 200 + Math.sin(a) * r, a + Math.PI / 2, 0, 0.5, 1, 0, 2]);
      });
      onState({ t: Date.now(), s: s, p: rows, b: bullets.map(function (b) { return [b.x, b.y, b.z]; }), r: [], z: el > 4 ? [200, 200, 150] : null, k: [], // tempesta de prova
        h: mode === 'rei' ? [200, 65, 200, 30] : null });
    }, 1000 / 30);
  }
})();
