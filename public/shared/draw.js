// Dibuix comú: mapa, tanc i bala. Coordenades del món en px (qui crida fa ctx.scale).
// Depèn de colors.js (window.TK_COLORS).
(function () {
  var C = window.TK_COLORS;

  // Mapa: terra, quadrícula subtil i parets amb vora fosca
  // Si hi ha biomes.js, fa servir les capes de terra i parets (cau per al darrer map)
  var cache = { map: null, ground: null, walls: null };
  function drawMap(ctx, map) {
    var t = map.tile, W = map.w * t, H = map.h * t;
    if (window.makeGroundCanvas && window.makeWallCanvas) {
      if (cache.map !== map) cache = { map: map, ground: window.makeGroundCanvas(map), walls: window.makeWallCanvas(map) };
      ctx.drawImage(cache.ground, 0, 0, W, H);
      ctx.drawImage(cache.walls, 0, 0, W, H);
      return;
    }
    ctx.fillStyle = C.floor;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var gx = 0; gx <= W; gx += t) { ctx.moveTo(gx + 0.5, 0); ctx.lineTo(gx + 0.5, H); }
    for (var gy = 0; gy <= H; gy += t) { ctx.moveTo(0, gy + 0.5); ctx.lineTo(W, gy + 0.5); }
    ctx.stroke();
    ctx.fillStyle = C.wall;
    ctx.strokeStyle = C.wallEdge;
    ctx.lineWidth = 3;
    for (var y = 0; y < map.h; y++) {
      var row = map.walls[y] || '';
      for (var x = 0; x < map.w; x++) {
        if (row[x] !== '1') continue;
        ctx.fillRect(x * t, y * t, t, t);
        ctx.strokeRect(x * t + 1.5, y * t + 1.5, t - 3, t - 3);
      }
    }
  }

  // Tanc pla tipus pictograma: cadenes, cos, torreta i canó cap a angle
  function drawTank(ctx, x, y, angle, color, alive) {
    var dead = !alive;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#111317';
    // cadenes
    ctx.fillStyle = dead ? '#3a3c40' : '#1d2024';
    ctx.fillRect(-9, -12, 18, 6);
    ctx.fillRect(-9, 6, 18, 6);
    // cos
    ctx.fillStyle = dead ? '#55585e' : color;
    ctx.fillRect(-7, -6, 14, 12);
    ctx.strokeRect(-7, -6, 14, 12);
    // canó
    ctx.fillRect(0, -2, 18, 4);
    ctx.strokeRect(0, -2, 18, 4);
    // torreta
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // carcassa: creu fosca damunt
    if (dead) {
      ctx.strokeStyle = '#1a1a1a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-7, -7); ctx.lineTo(7, 7);
      ctx.moveTo(7, -7); ctx.lineTo(-7, 7);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Bala petita clara amb vora
  function drawBullet(ctx, x, y) {
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#f4f1e6';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#111317';
    ctx.stroke();
  }

  // Mapa de mostra 24x14 simètric (per a modes de prova)
  var half = ['00000000000', '00000000000', '00011100000', '00010000000', '00000000000', '00000000011'];
  var mid = half.map(function (h) { return '1' + h + h.split('').reverse().join('') + '1'; });
  var edge = '111111111111111111111111';
  var DEMO_MAP = { w: 24, h: 14, tile: 40, walls: [edge].concat(mid, mid.slice().reverse(), [edge]) };

  window.TKDraw = { drawMap: drawMap, drawTank: drawTank, drawBullet: drawBullet, TANK_R: 14, DEMO_MAP: DEMO_MAP };
})();
