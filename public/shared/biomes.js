// Biomes de Tankada: paletes i textures procedurals de terra i parets (pantalla i mòbil).
// Classic script, globals: window.BIOMES, window.makeGroundCanvas(map), window.makeWallCanvas(map).
// Tot és determinista amb map.seed i sense imatges externes.
(function () {
  var BIOMES = window.BIOMES = {
    bosc: { terra: '#3b4a2c', terra2: '#2a3720', paret: '#1a2c16', paretTop: '#3f6a2e', cel: '#a9c7d8', boira: 'rgba(24,40,22,0.35)',
      decorColors: ['#4f7a35', '#6b8f3e', '#2d4a22', '#7a5a3a', '#b8402e'], nomCatala: 'Bosc' },
    desert: { terra: '#d4b47a', terra2: '#b8935a', paret: '#7e5232', paretTop: '#c28a56', cel: '#f0d9a8', boira: 'rgba(230,200,150,0.3)',
      decorColors: ['#6f8a3a', '#a07850', '#6e5a40', '#e8d4a0'], nomCatala: 'Desert' },
    neu: { terra: '#e3ebf1', terra2: '#c4d3e0', paret: '#6a8bab', paretTop: '#d2e8f6', cel: '#dde8f0', boira: 'rgba(220,235,245,0.35)',
      decorColors: ['#9fb4c4', '#7d8f9c', '#ffffff', '#5d7a8f'], nomCatala: 'Neu' },
    ruines: { terra: '#4b4b4e', terra2: '#38383b', paret: '#5e3226', paretTop: '#a5584a', cel: '#9a9a9a', boira: 'rgba(60,60,60,0.35)',
      decorColors: ['#7a7a76', '#8a6a4a', '#5a5a5a', '#c9b48a'], nomCatala: 'Ruines' },
    volca: { terra: '#2e2624', terra2: '#1b1615', paret: '#140f0e', paretTop: '#3d3330', cel: '#4a2a20', boira: 'rgba(80,30,10,0.35)',
      decorColors: ['#ff6a1a', '#ffb030', '#3a302c', '#5a4a44'], nomCatala: 'Volcà' }
  };

  function biomeOf(map) { return BIOMES[map && map.biome] ? map.biome : 'bosc'; }

  // PRNG determinista (mulberry32)
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hex(c) { var n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }

  function newCanvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  // Soroll de valors en una graella de cel·la `cell`, interpolat suau
  function valueNoise(rnd, w, h, cell) {
    var gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2, g = new Float32Array(gw * gh);
    for (var i = 0; i < g.length; i++) g[i] = rnd();
    return function (x, y) {
      var fx = x / cell, fy = y / cell, ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      var a = g[iy * gw + ix], b = g[iy * gw + ix + 1], c = g[(iy + 1) * gw + ix], d = g[(iy + 1) * gw + ix + 1];
      return a + (b - a) * tx + (c + (d - c) * tx - a - (b - a) * tx) * ty;
    };
  }

  // --- Terra ---
  function makeGroundCanvas(map) {
    var name = biomeOf(map), B = BIOMES[name];
    var t = map.tile || 40, W = (map.w || 24) * t, H = (map.h || 14) * t;
    var seed = (map.seed | 0) || 1, rnd = rng(seed);
    var c = newCanvas(W, H), ctx = c.getContext('2d');
    var n1 = valueNoise(rnd, W, H, 90), n2 = valueNoise(rnd, W, H, 24), n3 = valueNoise(rnd, W, H, 6);
    var c1 = hex(B.terra), c2 = hex(B.terra2);
    var grain = { bosc: 0.1, desert: 0.06, neu: 0.04, ruines: 0.22, volca: 0.16 }[name];
    var img = ctx.createImageData(W, H), d = img.data;
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var big = n1(x, y), v = big * 0.55 + n2(x, y) * 0.3 + n3(x, y) * 0.15;
        // Desert: ondulacions de duna que segueixen el soroll gran
        if (name === 'desert') v = v * 0.75 + 0.25 * (0.5 + 0.5 * Math.sin((x * 0.8 + y * 0.45) / 6 + big * 9));
        v += (rnd() - 0.5) * grain;
        v = v < 0 ? 0 : v > 1 ? 1 : v;
        var i = (y * W + x) * 4;
        d[i] = c1[0] + (c2[0] - c1[0]) * v;
        d[i + 1] = c1[1] + (c2[1] - c1[1]) * v;
        d[i + 2] = c1[2] + (c2[2] - c1[2]) * v;
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    groundExtras[name](ctx, rnd, W, H, B);
    (map.decor || []).forEach(function (e) { drawDecor(ctx, e, name, B, rnd); });
    return c;
  }

  // Esquerda en zig-zag (polilínia) des de (x,y)
  function crack(ctx, rnd, x, y, len, segs) {
    var a = rnd() * Math.PI * 2;
    ctx.moveTo(x, y);
    for (var i = 0; i < segs; i++) {
      a += (rnd() - 0.5) * 1.4;
      x += Math.cos(a) * len / segs; y += Math.sin(a) * len / segs;
      ctx.lineTo(x, y);
    }
  }

  // Detalls de terra propis de cada bioma
  var groundExtras = {
    bosc: function (ctx, rnd, W, H, B) {
      ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      for (var i = 0; i < 700; i++) {
        var x = rnd() * W, y = rnd() * H;
        ctx.strokeStyle = B.decorColors[i % 3];
        ctx.globalAlpha = 0.35 + rnd() * 0.3;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 4, y - 3 - rnd() * 4); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
    desert: function (ctx, rnd, W, H) {
      ctx.fillStyle = 'rgba(90,60,30,0.25)';
      for (var i = 0; i < 300; i++) ctx.fillRect(rnd() * W, rnd() * H, 1.5, 1.5);
    },
    neu: function (ctx, rnd, W, H) {
      ctx.fillStyle = 'rgba(150,180,210,0.18)';
      for (var i = 0; i < 18; i++) { ctx.beginPath(); ctx.ellipse(rnd() * W, rnd() * H, 20 + rnd() * 40, 8 + rnd() * 16, rnd() * 3, 0, 7); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      for (i = 0; i < 400; i++) ctx.fillRect(rnd() * W, rnd() * H, 1, 1);
    },
    ruines: function (ctx, rnd, W, H) {
      ctx.strokeStyle = 'rgba(20,20,22,0.6)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (var i = 0; i < 22; i++) crack(ctx, rnd, rnd() * W, rnd() * H, 40 + rnd() * 60, 6);
      ctx.stroke();
      // línies de carretera esborrades
      ctx.fillStyle = 'rgba(220,210,170,0.12)';
      for (i = 0; i < W; i += 60) ctx.fillRect(i + 10, H / 2 - 2, 30, 4);
      ctx.fillStyle = 'rgba(120,110,100,0.5)';
      for (i = 0; i < 260; i++) ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 2);
    },
    volca: function (ctx, rnd, W, H) {
      // Esquerdes de lava brillant: halo + nucli clar
      ctx.beginPath();
      for (var i = 0; i < 16; i++) crack(ctx, rnd, rnd() * W, rnd() * H, 50 + rnd() * 90, 7);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255,80,10,0.35)'; ctx.lineWidth = 6; ctx.stroke();
      ctx.strokeStyle = '#ff6a1a'; ctx.lineWidth = 2; ctx.stroke();
      ctx.strokeStyle = '#ffd060'; ctx.lineWidth = 0.8; ctx.stroke();
    }
  };

  // Element de decor [tipus, x, y, rot, escala]; tipus desconegut = taca petita
  function drawDecor(ctx, e, name, B, rnd) {
    var type = e[0], s = +e[4] || 1, dc = B.decorColors;
    ctx.save();
    ctx.translate(+e[1] || 0, +e[2] || 0);
    ctx.rotate(+e[3] || 0);
    ctx.scale(s, s);
    var lava = name === 'volca';
    function blob(r, col) { ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fillStyle = col; ctx.fill(); }
    function shadow(r) { ctx.beginPath(); ctx.ellipse(3, 4, r, r * 0.8, 0, 0, 7); ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fill(); }
    switch (type) {
      case 'matoll':
        shadow(11);
        for (var i = 0; i < 5; i++) {
          var a = i * 1.26, r = 6;
          ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 6, 0, 7);
          ctx.fillStyle = name === 'neu' ? '#5d7a6a' : name === 'desert' ? '#7f8a48' : dc[2]; ctx.fill();
        }
        blob(5, name === 'neu' ? '#e8f0f4' : dc[0]);
        break;
      case 'herba':
        ctx.strokeStyle = name === 'desert' ? '#a39050' : dc[1]; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
        ctx.beginPath();
        for (i = 0; i < 7; i++) { ctx.moveTo(i * 2 - 6, 3); ctx.lineTo(i * 3 - 9, -5 - (i % 3) * 2); }
        ctx.stroke();
        break;
      case 'bolet':
        shadow(5);
        blob(5, '#c0392b');
        ctx.fillStyle = '#fff'; ctx.fillRect(-2, -2, 1.5, 1.5); ctx.fillRect(1, 1, 1.5, 1.5); ctx.fillRect(1, -3, 1.2, 1.2);
        break;
      case 'tronc':
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-15, -2, 32, 10);
        ctx.fillStyle = lava ? '#1a1210' : '#6b4a2e'; ctx.fillRect(-16, -5, 32, 10);
        ctx.fillStyle = lava ? '#ff6a1a' : '#a07a50'; ctx.beginPath(); ctx.ellipse(16, 0, 3, 5, 0, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(10, -2); ctx.moveTo(-8, 2); ctx.lineTo(12, 2); ctx.stroke();
        break;
      case 'roca':
        shadow(10);
        ctx.beginPath(); ctx.moveTo(-10, 2); ctx.lineTo(-6, -8); ctx.lineTo(5, -9); ctx.lineTo(11, -1); ctx.lineTo(6, 8); ctx.lineTo(-6, 8); ctx.closePath();
        ctx.fillStyle = name === 'desert' ? '#9a7048' : name === 'neu' ? '#7d8f9c' : lava ? '#3a302c' : '#77736c'; ctx.fill();
        ctx.beginPath(); ctx.moveTo(-6, -8); ctx.lineTo(5, -9); ctx.lineTo(4, -2); ctx.lineTo(-5, 0); ctx.closePath();
        ctx.fillStyle = name === 'neu' ? '#f4f8fb' : 'rgba(255,255,255,0.22)'; ctx.fill();
        break;
      case 'cactus':
        shadow(7);
        ctx.fillStyle = '#4e7a33';
        ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill();
        ctx.fillRect(-12, -2.5, 24, 5); ctx.fillRect(-2.5, -11, 5, 9);
        ctx.fillStyle = '#6ea048'; ctx.beginPath(); ctx.arc(-1, -1, 3, 0, 7); ctx.fill();
        break;
      case 'crater':
        ctx.beginPath(); ctx.arc(0, 0, 14, 0, 7); ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
        ctx.beginPath(); ctx.arc(1, 1, 10, 0, 7); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
        if (lava) blob(4, '#ff6a1a');
        break;
      case 'petjades':
        ctx.fillStyle = name === 'neu' ? 'rgba(90,120,150,0.35)' : 'rgba(0,0,0,0.22)';
        for (i = 0; i < 6; i++) { ctx.beginPath(); ctx.ellipse(i * 7 - 18, (i % 2) * 6 - 3, 2.5, 1.6, 0, 0, 7); ctx.fill(); }
        break;
      case 'bassal':
        ctx.beginPath(); ctx.ellipse(0, 0, 14, 9, 0, 0, 7);
        ctx.fillStyle = lava ? '#ff5a10' : name === 'neu' ? '#a8d0ea' : name === 'desert' ? '#5f8fa0' : '#2c3e48'; ctx.fill();
        ctx.beginPath(); ctx.ellipse(-4, -3, 5, 2, 0, 0, 7);
        ctx.fillStyle = lava ? '#ffd060' : 'rgba(255,255,255,0.35)'; ctx.fill();
        break;
      case 'runa':
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-8, -3, 18, 12);
        var cols = ['#8a7a6a', '#a5584a', '#6e6e6a'];
        for (i = 0; i < 5; i++) { ctx.fillStyle = cols[i % 3]; ctx.fillRect(i * 4 - 10, (i % 3) * 3 - 5, 5, 4); }
        break;
      case 'ferralla':
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-9, -3, 22, 12);
        ctx.fillStyle = '#4a4440'; ctx.fillRect(-11, -6, 20, 10);
        ctx.fillStyle = '#8a4a2a'; ctx.fillRect(-7, -4, 8, 4); ctx.fillRect(3, 0, 5, 3);
        break;
      case 'esquerda':
        ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(-6, -3); ctx.lineTo(0, 2); ctx.lineTo(7, -2); ctx.lineTo(14, 1);
        ctx.lineWidth = lava ? 3 : 1.5; ctx.strokeStyle = lava ? '#ff6a1a' : 'rgba(0,0,0,0.45)'; ctx.stroke();
        break;
      default:
        blob(4, 'rgba(0,0,0,0.25)');
    }
    ctx.restore();
  }

  // --- Parets ---
  // Afegeix al path un rectangle amb radi per cantonada (tl, tr, br, bl)
  function rrect(ctx, x0, y0, x1, y1, tl, tr, br, bl) {
    ctx.moveTo(x0 + tl, y0);
    ctx.lineTo(x1 - tr, y0); if (tr) ctx.arcTo(x1, y0, x1, y0 + tr, tr);
    ctx.lineTo(x1, y1 - br); if (br) ctx.arcTo(x1, y1, x1 - br, y1, br);
    ctx.lineTo(x0 + bl, y1); if (bl) ctx.arcTo(x0, y1, x0, y1 - bl, bl);
    ctx.lineTo(x0, y0 + tl); if (tl) ctx.arcTo(x0, y0, x0 + tl, y0, tl);
    ctx.closePath();
  }

  // Forma d'un bloc de paret: només arrodoneix i retalla els costats sense veí
  // inset = [costats, dalt, baix lliure]
  function blockPath(ctx, tiles, t, rad, ins) {
    ctx.beginPath();
    tiles.forEach(function (q) {
      var x = q.c * t, y = q.r * t, n = q.n;
      var x0 = x + (n.L ? 0 : ins[0]), x1 = x + t - (n.R ? 0 : ins[0]);
      var y0 = y + (n.U ? 0 : ins[1]), y1 = y + t - (n.D ? 0 : ins[2]);
      rrect(ctx, x0, y0, x1, y1,
        !n.L && !n.U ? rad : 0, !n.R && !n.U ? rad : 0, !n.R && !n.D ? rad : 0, !n.L && !n.D ? rad : 0);
    });
  }

  function makeWallCanvas(map) {
    var name = biomeOf(map), B = BIOMES[name];
    var t = map.tile || 40, w = map.w || 24, h = map.h || 14, W = w * t, H = h * t;
    var rnd = rng(((map.seed | 0) || 1) ^ 0x9e3779b9);
    var c = newCanvas(W, H), ctx = c.getContext('2d');
    var walls = map.walls || [];
    function isW(r, cc) { return r < 0 || r >= h || cc < 0 || cc >= w || (walls[r] || '')[cc] === '1'; }
    var tiles = [];
    for (var r = 0; r < h; r++) for (var cc = 0; cc < w; cc++) {
      if (!isW(r, cc)) continue;
      tiles.push({ r: r, c: cc, rnd: rnd(), n: { L: isW(r, cc - 1), R: isW(r, cc + 1), U: isW(r - 1, cc), D: isW(r + 1, cc) } });
    }
    if (name === 'bosc') { trees(ctx, tiles, t, B, rnd); return c; }

    var rad = { desert: 12, volca: 10, neu: 3, ruines: 0 }[name];
    // 1) ombra projectada cap a baix a la dreta (un sol fill: sense sumar transparències)
    ctx.save();
    ctx.translate(6, 7);
    blockPath(ctx, tiles, t, rad, [1, 1, 1]);
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fill();
    ctx.restore();
    // 2) costat fosc (tota la rajola) i 3) cara superior més clara, aixecada
    blockPath(ctx, tiles, t, rad, [1, 1, 1]);
    ctx.fillStyle = B.paret; ctx.fill();
    blockPath(ctx, tiles, t, rad, [3, 2, 8]);
    ctx.fillStyle = B.paretTop; ctx.fill();
    // 4) detalls dins la cara superior
    ctx.save();
    ctx.clip();
    wallDetails[name](ctx, tiles, t, B, rnd);
    ctx.restore();
    if (name === 'ruines') rubble(ctx, tiles, t, rnd);
    return c;
  }

  // Bosc: copes d'arbre que es solapen, amb ombra i llum
  function trees(ctx, tiles, t, B, rnd) {
    var pts = tiles.map(function (q) {
      return { x: q.c * t + t / 2 + (rnd() - 0.5) * 6, y: q.r * t + t / 2 + (rnd() - 0.5) * 6, r: t * (0.5 + rnd() * 0.08) };
    });
    ctx.beginPath();
    pts.forEach(function (p) { ctx.moveTo(p.x + 7 + p.r, p.y + 8); ctx.arc(p.x + 7, p.y + 8, p.r, 0, 7); });
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill();
    ctx.beginPath();
    pts.forEach(function (p) { ctx.moveTo(p.x + p.r, p.y); ctx.arc(p.x, p.y, p.r, 0, 7); });
    ctx.fillStyle = B.paret; ctx.fill();
    pts.forEach(function (p) {
      for (var i = 0; i < 4; i++) {
        var a = rnd() * 7, d = p.r * 0.35;
        ctx.beginPath(); ctx.arc(p.x - 2 + Math.cos(a) * d, p.y - 3 + Math.sin(a) * d, p.r * 0.45, 0, 7);
        ctx.fillStyle = i % 2 ? B.paretTop : '#355c27'; ctx.fill();
      }
      ctx.beginPath(); ctx.arc(p.x - p.r * 0.3, p.y - p.r * 0.35, p.r * 0.22, 0, 7);
      ctx.fillStyle = 'rgba(160,210,110,0.35)'; ctx.fill();
    });
  }

  var wallDetails = {
    desert: function (ctx, tiles, t, B, rnd) {
      ctx.strokeStyle = 'rgba(255,230,190,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      tiles.forEach(function (q) {
        var y = q.r * t + 8 + q.rnd * 12;
        ctx.moveTo(q.c * t, y); ctx.quadraticCurveTo(q.c * t + t / 2, y + 4, q.c * t + t, y);
      });
      ctx.stroke();
      ctx.fillStyle = 'rgba(80,40,20,0.3)';
      tiles.forEach(function (q) { for (var i = 0; i < 4; i++) ctx.fillRect(q.c * t + rnd() * t, q.r * t + rnd() * t, 2, 2); });
    },
    neu: function (ctx, tiles, t) {
      // juntes entre blocs de gel i reflex diagonal
      ctx.strokeStyle = 'rgba(110,150,190,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath();
      tiles.forEach(function (q) { var x = q.c * t, y = q.r * t; ctx.rect(x + 0.5, y + 0.5, t - 1, t - 1); });
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3;
      ctx.beginPath();
      tiles.forEach(function (q) { var x = q.c * t, y = q.r * t; ctx.moveTo(x + 8, y + 22); ctx.lineTo(x + 22, y + 8); });
      ctx.stroke();
    },
    ruines: function (ctx, tiles, t) {
      // maons: filades cada 8 px amb juntes alternades
      ctx.strokeStyle = 'rgba(60,25,18,0.55)'; ctx.lineWidth = 1;
      ctx.beginPath();
      tiles.forEach(function (q) {
        var x = q.c * t, y = q.r * t;
        for (var j = 0; j < 5; j++) {
          var yy = y + j * 8 + 0.5;
          ctx.moveTo(x, yy); ctx.lineTo(x + t, yy);
          for (var k = (j % 2) * 7; k < t; k += 14) { ctx.moveTo(x + k + 0.5, yy); ctx.lineTo(x + k + 0.5, yy + 8); }
        }
      });
      ctx.stroke();
      // trencs: osques fosques a algunes rajoles
      ctx.fillStyle = '#3a1f18';
      tiles.forEach(function (q) {
        if (q.rnd > 0.35) return;
        var x = q.c * t + (q.rnd > 0.17 ? t : 0), y = q.r * t, s = q.rnd > 0.17 ? -1 : 1;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + s * 18, y); ctx.lineTo(x + s * 8, y + 10); ctx.lineTo(x, y + 16); ctx.fill();
      });
    },
    volca: function (ctx, tiles, t, B, rnd) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      tiles.forEach(function (q) { ctx.beginPath(); ctx.arc(q.c * t + 12, q.r * t + 10, 9, 0, 7); ctx.fill(); });
      ctx.beginPath();
      tiles.forEach(function (q) { if (q.rnd < 0.4) crack(ctx, rnd, q.c * t + t / 2, q.r * t + t / 2, 26, 4); });
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,80,10,0.4)'; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = '#ff7a20'; ctx.lineWidth = 1.6; ctx.stroke();
    }
  };

  // Runa caiguda al peu dels murs trencats
  function rubble(ctx, tiles, t, rnd) {
    tiles.forEach(function (q) {
      if (q.rnd > 0.35 || q.n.D) return;
      for (var i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? '#8a4a3c' : '#6e6e6a';
        ctx.fillRect(q.c * t + rnd() * t, (q.r + 1) * t + rnd() * 6, 3 + rnd() * 3, 2 + rnd() * 2);
      }
    });
  }

  window.makeGroundCanvas = makeGroundCanvas;
  window.makeWallCanvas = makeWallCanvas;
})();
