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

  socket.on('lobby', function (msg) { renderLobby(msg.players || []); });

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
    $('hint').textContent = on < 2 ? 'Calen 2 jugadors connectats' : 'Tot a punt. Prem Començar';
    // Marcador lateral ordenat per punts
    var sc = $('score');
    sc.innerHTML = '';
    list.slice().sort(function (a, b) { return b.score - a.score; })
      .forEach(function (p) { sc.appendChild(playerRow(p, p.score)); });
  }

  // Els clics són gestos d'usuari: hi creem/reprenem l'AudioContext
  $('start').onclick = function () { audio(); socket.emit('game:start', {}); };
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
    prev = cur;
    cur = st;
    if (st.s === 'lobby') showLobby(); // la sala ha tornat a lobby
  });

  socket.on('event', function (ev) {
    if (ev.type === 'hit') onHit(ev);
    else if (ev.type === 'round_end') {
      roundMsg = { text: ev.winner == null ? 'Empat' : nameOf(ev.winner) + ' guanya la ronda', until: performance.now() + 3000 };
      fanfare([523, 659, 784]);
    } else if (ev.type === 'game_over') {
      fanfare([523, 659, 784, 1047, 784, 1047]);
      var p = byId(ev.winner);
      $('winner').textContent = p ? p.name : 'Empat';
      $('winner').style.color = p ? p.color : '#ffcc33';
      $('final').classList.remove('hidden');
    }
  });

  // Esclat a l'última posició coneguda del tanc mort (by pot ser null)
  function onHit(ev) {
    boom();
    var q = cur && cur.p.find(function (q) { return q[0] === ev.victim; });
    if (q) booms.push({ x: q[1], y: q[2], at: performance.now() });
  }

  // Esclat de ~0,6 s: anell que creix i partícules radials en colors càlids
  var BOOM_MS = 600;
  function drawBooms(now) {
    booms = booms.filter(function (e) { return now - e.at < BOOM_MS; });
    booms.forEach(function (e) {
      var k = (now - e.at) / BOOM_MS;
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = '#ffcc33';
      ctx.beginPath();
      ctx.arc(e.x, e.y, 18 * (1 - k), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f58231';
      ctx.lineWidth = 4 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 10 + 30 * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#e6194b';
      for (var i = 0; i < 12; i++) {
        var a = i * Math.PI / 6 + e.at % 1, r = 8 + 40 * k;
        ctx.fillRect(e.x + Math.cos(a) * r - 2, e.y + Math.sin(a) * r - 2, 4, 4);
      }
    });
    ctx.globalAlpha = 1;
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
    TKDraw.drawMap(ctx, map);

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
      var p = byId(q[0]);
      var color = p ? p.color : TK_COLORS.tanks[i % 8];
      TKDraw.drawTank(ctx, x, y, a, color, alive);
      if (p) {
        ctx.fillStyle = alive ? '#f4f1e6' : 'rgba(244,241,230,.4)';
        ctx.fillText(p.name, x, y - TKDraw.TANK_R - 8);
      }
    });

    // Bales: sense id, interpolem per índex només si el nombre no canvia
    var ob = prev && prev.b.length === cur.b.length ? prev.b : cur.b;
    cur.b.forEach(function (b, i) {
      TKDraw.drawBullet(ctx, ob[i][0] + (b[0] - ob[i][0]) * k, ob[i][1] + (b[1] - ob[i][1]) * k);
    });
    drawBooms(now);
  }

  // Rètol central: compte enrere local (3 s) o resultat de la ronda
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

  resize();
  renderLobby([]);
  requestAnimationFrame(frame);

  // --- Mode ?fake=1: dades falses en local, pels mateixos handlers ---
  function fakeSocket() {
    var h = {};
    var fp = [
      { id: 'p1', name: 'Anna', color: TK_COLORS.tanks[0], score: 0, connected: true },
      { id: 'p2', name: 'Biel', color: TK_COLORS.tanks[1], score: 0, connected: true },
      { id: 'p3', name: 'Carla', color: TK_COLORS.tanks[2], score: 0, connected: true },
      { id: 'p4', name: 'Dani', color: TK_COLORS.tanks[3], score: 0, connected: false }
    ];
    var timer = null;
    function fire(name, data) { if (h[name]) h[name](data); }
    function lobby() { fire('lobby', { players: fp.map(function (p) { return Object.assign({}, p); }) }); }

    // Una ronda: countdown 3 s, playing 6 s, round_end 3 s
    function round() {
      clearInterval(timer);
      fire('map', TKDraw.DEMO_MAP);
      var t0 = performance.now(), winner, ended = false, nextHit = 4.5;
      winner = Math.random() < 0.2 ? null : fp[Math.floor(Math.random() * fp.length)].id;
      timer = setInterval(function () {
        var t = (performance.now() - t0) / 1000;
        var s = t < 3 ? 'countdown' : t < 9 ? 'playing' : 'round_end';
        var tp = Math.max(0, t - 3);
        var p = fp.map(function (pl, i) {
          var cx = 240 + (i % 2) * 480, cy = 160 + Math.floor(i / 2) * 240;
          var ph = tp * 1.4 + i;
          var ang = ph + Math.PI / 2;
          var alive = s !== 'round_end' || pl.id === winner ? 1 : 0;
          return [pl.id, Math.round(cx + Math.cos(ph) * 80), Math.round(cy + Math.sin(ph) * 80),
            +Math.atan2(Math.sin(ang), Math.cos(ang)).toFixed(2), alive];
        });
        // Bales que reboten d'una vora a l'altra (ona triangular)
        var tri = function (v, lo, hi) { var r = hi - lo, m = v % (2 * r); return lo + (m < r ? m : 2 * r - m); };
        var b = s === 'playing' ? [0, 1, 2].map(function (j) {
          return [Math.round(tri(tp * 260 + j * 300, 50, 910)), Math.round(tri(tp * 180 + j * 170, 50, 510))];
        }) : [];
        fire('state', { t: Math.round(t * 1000), p: p, b: b, s: s });
        // Hit fals cada ~1,5 s per veure els esclats (by null = desconnectat)
        if (s === 'playing' && t > nextHit) {
          nextHit = t + 1.5;
          fire('event', { type: 'hit', victim: fp[Math.floor(Math.random() * fp.length)].id, by: Math.random() < 0.3 ? null : 'p1' });
        }
        if (s === 'round_end' && !ended) {
          ended = true;
          fire('event', { type: 'hit', victim: fp[0].id, by: fp[1].id });
          var w = fp.find(function (pl) { return pl.id === winner; });
          if (w) w.score++;
          lobby();
          fire('event', { type: 'round_end', winner: winner });
          setTimeout(function () {
            if (w && w.score >= 5) { clearInterval(timer); fire('event', { type: 'game_over', winner: w.id }); }
            else round();
          }, 3000);
        }
      }, 1000 / 30);
    }

    setTimeout(function () {
      fire('connect');
      fire('room:created', { code: 'FAKE' });
      lobby();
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
