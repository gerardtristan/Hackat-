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
  var lastHit = null;      // onada 3: esclat i so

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

  $('start').onclick = function () { socket.emit('game:start', {}); };
  $('restart').onclick = function () { socket.emit('game:restart', {}); };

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
    prev = cur;
    cur = st;
    if (st.s === 'lobby') showLobby();
  });

  socket.on('event', function (ev) {
    if (ev.type === 'hit') onHit(ev);
    else if (ev.type === 'round_end') {
      roundMsg = { text: ev.winner == null ? 'Empat' : nameOf(ev.winner) + ' guanya la ronda', until: performance.now() + 3000 };
    } else if (ev.type === 'game_over') {
      var p = byId(ev.winner);
      $('winner').textContent = p ? p.name : 'Empat';
      $('winner').style.color = p ? p.color : '#ffcc33';
      $('final').classList.remove('hidden');
    }
  });

  // Ganxo per a l'onada 3 (esclat i so)
  function onHit(ev) { lastHit = ev; }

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
  }

  // Rètol central: compte enrere local (3 s) o resultat de la ronda
  function updateBanner(now) {
    var text = '';
    if (cur && cur.s === 'countdown') text = String(Math.max(1, 3 - Math.floor((now - countdownAt) / 1000)));
    else if (roundMsg && now < roundMsg.until) text = roundMsg.text;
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
      var t0 = performance.now(), winner, ended = false;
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
