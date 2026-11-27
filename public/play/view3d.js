// Tankada · vista 3D en primera persona des del canó (Three.js r128 global).
// Món: x -> X, y -> Z, alçada Y, 1 unitat = 1 px. window.TKView3D.init(canvas) retorna false si no hi ha WebGL.
(function () {
  // Paleta per defecte si encara no hi ha shared/biomes.js
  var DEF = { terra: '#2e3a2a', terra2: '#36452f', paret: '#c9b48a', paretTop: '#e3d2a8', cel: '#9cc3dc', boira: '#b9cfdc',
    decorColors: ['#4f6b3a', '#7a6a4f', '#6b6f73'], nomCatala: 'Bosc' };
  function palette(b) {
    var B = window.BIOMES || {};
    return Object.assign({}, DEF, B[b] || B.bosc || {});
  }

  var T, renderer, scene, camera, hemi, cannon, world = null, curMap = null;
  var G = {}, M = {}, tanks = {}, bullets = [], pups = [], booms = [], glowTex;
  var dummy, tmpColor, mapW = 960, mapH = 560;

  function init(canvas) {
    T = window.THREE;
    if (!T) return false;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: false, powerPreference: 'high-performance' });
    } catch (e) { return false; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    scene = new T.Scene();
    scene.background = new T.Color(DEF.cel);
    scene.fog = new T.Fog(DEF.boira, 150, 520);
    camera = new T.PerspectiveCamera(70, 1, 1, 2000);
    scene.add(camera); // la càmera porta el canó com a fill
    hemi = new T.HemisphereLight(0xffffff, 0x444444, 0.85);
    scene.add(hemi);
    var sun = new T.DirectionalLight(0xffffff, 0.65);
    sun.position.set(-300, 500, -200);
    scene.add(sun);
    dummy = new T.Object3D();
    tmpColor = new T.Color();

    // Geometries i materials compartits per tancs i bales (mai es destrueixen)
    G.body = new T.BoxGeometry(24, 8, 18);
    G.track = new T.BoxGeometry(28, 7, 5);
    G.turret = new T.CylinderGeometry(6, 7, 6, 10);
    G.barrel = new T.CylinderGeometry(1.4, 1.4, 16, 8);
    G.barrel.rotateZ(-Math.PI / 2); G.barrel.translate(10, 0, 0); // al llarg de +X
    G.bullet = new T.SphereGeometry(2.5, 8, 6);
    G.boom = new T.IcosahedronGeometry(1, 1);
    G.pu = new T.OctahedronGeometry(7, 0);
    M.track = new T.MeshLambertMaterial({ color: 0x1d2024 });
    M.wreck = new T.MeshLambertMaterial({ color: 0x3a3c40 });
    M.bullet = new T.MeshBasicMaterial({ color: 0xfff3c4 });
    glowTex = makeGlow();
    M.halo = new T.SpriteMaterial({ map: glowTex, color: 0xffcc33, blending: T.AdditiveBlending, depthWrite: false, transparent: true });
    M.fire = new T.SpriteMaterial({ map: glowTex, color: 0xff5a1a, blending: T.AdditiveBlending, depthWrite: false, transparent: true });

    // Canó propi fix davant la càmera, sempre per sobre de tot (no es fica dins les parets)
    M.cannon = new T.MeshLambertMaterial({ color: 0x2b2e33, depthTest: false });
    cannon = new T.Mesh(new T.CylinderGeometry(0.35, 0.5, 19, 10), M.cannon);
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(0, -3, -10.5); // punta a 20 davant, una mica sota el centre
    cannon.renderOrder = 10;
    camera.add(cannon);
    return true;
  }

  function makeGlow() {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new T.CanvasTexture(c);
  }

  // boira pot ser "rgba(r,g,b,a)" (capa 2D): la boira 3D és el cel tenyit amb aquest color segons l'alfa
  function fogColor(P) {
    var c = new T.Color(P.cel), m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?/.exec(P.boira || '');
    if (!m) { try { return c.set(P.boira || P.cel); } catch (e) { return c; } }
    return c.lerp(new T.Color(m[1] / 255, m[2] / 255, m[3] / 255), m[4] == null ? 1 : Number(m[4]));
  }

  function setMyColor(color) { M.cannon.color.set(color || '#2b2e33').multiplyScalar(0.55); }

  // PRNG determinista per a la variació de les parets (mateix mapa = mateix aspecte)
  function rng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Textura de maons per a les ruïnes
  function brickTex(base) {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var x = c.getContext('2d');
    x.fillStyle = base; x.fillRect(0, 0, 64, 64);
    x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 2;
    for (var r = 0; r < 8; r++) {
      x.beginPath(); x.moveTo(0, r * 8); x.lineTo(64, r * 8);
      for (var k = 0; k < 4; k++) { var bx = k * 16 + (r % 2) * 8; x.moveTo(bx, r * 8); x.lineTo(bx, r * 8 + 8); }
      x.stroke();
    }
    var t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }

  // Parts de paret per bioma: cada part és un InstancedMesh amb una instància per rajola "1"
  function wallParts(biome, P) {
    var lam = function (o) { return new T.MeshLambertMaterial(o || { color: 0xffffff }); };
    if (biome === 'desert') return [
      { geo: new T.DodecahedronGeometry(1, 0), mat: lam(), col: P.paret, place: function (d, h, r) { d.scale.set(22, h / 2, 22); d.position.y = h * 0.4; d.rotation.set(r() * 0.4, r() * 6.3, r() * 0.4); } },
      { geo: new T.DodecahedronGeometry(1, 0), mat: lam(), col: P.paretTop, place: function (d, h, r) { d.scale.set(10, h / 4, 10); d.position.set((r() - 0.5) * 20, h * 0.75, (r() - 0.5) * 20); d.rotation.set(r(), r() * 6.3, r()); } }
    ];
    if (biome === 'neu') return [
      { geo: new T.BoxGeometry(1, 1, 1), mat: lam(), col: P.paret, place: function (d, h, r) { d.scale.set(38, h, 38); d.position.y = h / 2; d.rotation.y = (r() - 0.5) * 0.3; } },
      { geo: new T.BoxGeometry(1, 1, 1), mat: lam(), col: '#f4f8fb', place: function (d, h, r) { d.scale.set(40, 3, 40); d.position.y = h + 1.5; d.rotation.y = (r() - 0.5) * 0.3; } }
    ];
    if (biome === 'ruines') return [
      { geo: new T.BoxGeometry(1, 1, 1), mat: lam({ map: brickTex('#ffffff') }), col: P.paret, place: function (d, h) { d.scale.set(40, h, 40); d.position.y = h / 2; } },
      { geo: new T.BoxGeometry(1, 1, 1), mat: lam(), col: P.paretTop, place: function (d, h, r) { d.scale.set(42, 3, 42); d.position.y = h + 1.5; d.rotation.y = (r() - 0.5) * 0.1; } }
    ];
    if (biome === 'volca') return [
      { geo: new T.DodecahedronGeometry(1, 0), mat: lam(), col: P.paret, place: function (d, h, r) { d.scale.set(23, h / 2, 23); d.position.y = h * 0.4; d.rotation.set(0, r() * 6.3, 0); } },
      // lava: un octàedre més ample que treu les puntes per les juntes de la roca
      { geo: new T.OctahedronGeometry(1, 0), mat: new T.MeshBasicMaterial({ color: 0xffffff }), col: '#ff5a1a', place: function (d, h, r) { d.scale.set(27, h * 0.45, 27); d.position.y = h * 0.35; d.rotation.set(0, r() * 6.3, 0); } }
    ];
    // bosc (i qualsevol bioma desconegut): avet de tronc + dues copes còniques
    return [
      { geo: new T.CylinderGeometry(3, 4, 1, 6), mat: lam(), col: '#5b3f2a', place: function (d, h) { d.scale.set(1, h * 0.35, 1); d.position.y = h * 0.175; } },
      { geo: new T.ConeGeometry(19, 1, 7), mat: lam(), col: P.paretTop, place: function (d, h, r) { d.scale.set(1, h * 0.55, 1); d.position.y = h * 0.5; d.rotation.y = r() * 6.3; } },
      { geo: new T.ConeGeometry(13, 1, 7), mat: lam(), col: '#5a9442', place: function (d, h, r) { d.scale.set(1, h * 0.4, 1); d.position.y = h * 0.8; d.rotation.y = r() * 6.3; } }
    ];
  }

  // Decor 3D només per als tipus que valen la pena; la resta ja surt pintat al terra
  function decorMesh(type, col) {
    var m = new T.MeshLambertMaterial({ color: col }), o;
    if (type === 'matoll') { o = new T.Mesh(new T.IcosahedronGeometry(7, 0), m); o.scale.y = 0.7; o.position.y = 3; }
    else if (type === 'roca') { o = new T.Mesh(new T.DodecahedronGeometry(6, 0), m); o.scale.y = 0.6; o.position.y = 2; }
    else if (type === 'cactus') { o = new T.Mesh(new T.CylinderGeometry(2.5, 3, 16, 6), m); o.position.y = 8; }
    else if (type === 'tronc') { o = new T.Mesh(new T.CylinderGeometry(3, 3, 22, 6), m); o.rotation.z = Math.PI / 2; o.position.y = 3; }
    else if (type === 'bolet') { o = new T.Mesh(new T.ConeGeometry(4, 4, 6), m); o.position.y = 4; }
    else { m.dispose(); return null; }
    var g = new T.Group(); g.add(o);
    return g;
  }

  function groundCanvas(map) {
    try { if (window.makeGroundCanvas) return window.makeGroundCanvas(map); } catch (e) {}
    var c = document.createElement('canvas'); c.width = map.w * map.tile; c.height = map.h * map.tile;
    if (window.TKDraw) TKDraw.drawMap(c.getContext('2d'), map); // reserva: el terra pla de draw.js
    return c;
  }

  function disposeTree(o) {
    o.traverse(function (n) {
      if (n.isInstancedMesh && n.dispose) n.dispose(); // allibera els buffers de matrius i colors d'instància
      if (n.geometry) n.geometry.dispose();
      if (n.material) [].concat(n.material).forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); });
    });
  }

  // Reconstrueix l'escena només quan arriba un mapa nou
  function setMap(map) {
    if (!renderer || !map || map === curMap) return;
    curMap = map;
    if (world) { scene.remove(world); disposeTree(world); }
    world = new T.Group();
    scene.add(world);
    var P = palette(map.biome), t = map.tile;
    mapW = map.w * t; mapH = map.h * t;
    scene.background.set(P.cel);
    scene.fog.color.copy(fogColor(P));
    hemi.color.set(P.cel); hemi.groundColor.set(P.terra);

    var tex = new T.CanvasTexture(groundCanvas(map));
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    var ground = new T.Mesh(new T.PlaneGeometry(mapW, mapH), new T.MeshLambertMaterial({ map: tex }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(mapW / 2, 0, mapH / 2);
    world.add(ground);
    var outer = new T.Mesh(new T.PlaneGeometry(6000, 6000), new T.MeshLambertMaterial({ color: P.terra2 }));
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(mapW / 2, -0.5, mapH / 2);
    world.add(outer);

    // Parets: una instància per rajola de cada part
    var tiles = [];
    (map.walls || []).forEach(function (row, r) {
      for (var c = 0; c < row.length; c++) if (row[c] === '1') tiles.push([c * t + t / 2, r * t + t / 2]);
    });
    var r = rng(map.seed || 7), heights = tiles.map(function () { return 30 + r() * 20; });
    wallParts(map.biome, P).forEach(function (part) {
      var im = new T.InstancedMesh(part.geo, part.mat, Math.max(1, tiles.length));
      im.count = tiles.length;
      tiles.forEach(function (p, i) {
        dummy.position.set(0, 0, 0); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
        part.place(dummy, heights[i], r);
        dummy.position.x += p[0]; dummy.position.z += p[1];
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        im.setColorAt(i, tmpColor.set(part.col).multiplyScalar(0.85 + r() * 0.3));
      });
      world.add(im);
    });

    var cols = P.decorColors && P.decorColors.length ? P.decorColors : DEF.decorColors;
    (map.decor || []).forEach(function (d, i) {
      if (!Array.isArray(d)) return;
      var o = decorMesh(d[0], cols[i % cols.length]);
      if (!o) return;
      var s = Number(d[4]) || 1;
      o.position.set(Number(d[1]) || 0, 0, Number(d[2]) || 0);
      o.rotation.y = -(Number(d[3]) || 0);
      o.scale.set(s, s, s);
      world.add(o);
    });
  }

  // Tanc low-poly: cos, erugues, torreta, canó i nom a sobre (creat un cop per jugador)
  function colorMat(color) {
    var k = 'c' + color;
    return M[k] || (M[k] = new T.MeshLambertMaterial({ color: color }));
  }
  function nameSprite(name, color) {
    var c = document.createElement('canvas'); c.width = 256; c.height = 64;
    var x = c.getContext('2d');
    x.font = '700 34px Inter, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,.8)'; x.strokeText(name, 128, 32);
    x.fillStyle = color; x.fillText(name, 128, 32);
    var s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false, fog: false }));
    s.scale.set(40, 10, 1);
    s.position.y = 32;
    return s;
  }
  function makeTank(color, name) {
    var g = new T.Group(), paint = colorMat(color);
    var body = new T.Mesh(G.body, paint); body.position.y = 7;
    var tl = new T.Mesh(G.track, M.track); tl.position.set(0, 3.5, -10.5);
    var tr = new T.Mesh(G.track, M.track); tr.position.set(0, 3.5, 10.5);
    var tur = new T.Mesh(G.turret, paint); tur.position.y = 14;
    var bar = new T.Mesh(G.barrel, paint); bar.position.y = 14;
    g.add(body, tl, tr, tur, bar);
    var fire = new T.Sprite(M.fire); fire.position.y = 16; fire.visible = false; // halo de foc quan crema
    g.userData = { paint: [body, tur, bar], mat: paint, alive: true, label: nameSprite(name, color), fire: fire };
    g.add(g.userData.label, fire);
    scene.add(g);
    return g;
  }

  function explode(x, y, color) {
    if (!renderer) return;
    var core = new T.Mesh(G.boom, new T.MeshBasicMaterial({ color: 0xffb030, transparent: true, depthWrite: false }));
    var halo = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: color || 0xff7a20, blending: T.AdditiveBlending, transparent: true, depthWrite: false }));
    core.position.set(x, 10, y); halo.position.set(x, 12, y);
    scene.add(core, halo);
    booms.push({ core: core, halo: halo, t0: performance.now() });
  }

  // Projecta un punt del món (x, y, alçada) a coordenades de pantalla (px del client)
  var pv = null;
  function project(x, y, h) {
    if (!renderer) return null;
    pv = pv || new T.Vector3();
    pv.set(x, h, y).project(camera);
    var r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + (pv.x + 1) / 2 * r.width, y: r.top + (1 - pv.y) / 2 * r.height, front: pv.z < 1 };
  }

  // v = {cam:{x,y,a,rise}|null, tanks:[{id,x,y,a,alive,color,name,me}], bullets:[[x,y]...]}
  function render(v) {
    var cv = renderer.domElement, w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    var px = renderer.getPixelRatio();
    if (cv.width !== Math.floor(w * px) || cv.height !== Math.floor(h * px)) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
    }

    var c = v.cam;
    if (!c) { // sense tanc propi: vista general del mapa
      camera.position.set(mapW / 2, 420, mapH + 260);
      camera.lookAt(mapW / 2, 0, mapH / 2 - 40);
      scene.fog.near = 600; scene.fog.far = 1600;
    } else {
      var rise = c.rise || 0, cos = Math.cos(c.a), sin = Math.sin(c.a);
      camera.position.set(c.x, 16 + rise, c.y);
      camera.lookAt(c.x + cos * (1 + rise), 16 - rise, c.y + sin * (1 + rise)); // en morir puja i mira avall
      scene.fog.near = 150 + rise * 2; scene.fog.far = 520 + rise * 3;
    }
    cannon.visible = !!c && !c.rise;

    var seen = {};
    v.tanks.forEach(function (p) {
      var g = tanks[p.id] || (tanks[p.id] = makeTank(p.color, p.name));
      seen[p.id] = 1;
      g.visible = !(p.me && p.alive && c); // el meu tanc només es veu quan sóc una carcassa
      g.position.set(p.x, 0, p.y);
      g.rotation.y = -p.a;
      var u = g.userData;
      if (u.alive !== p.alive) {
        u.alive = p.alive;
        u.paint.forEach(function (m) { m.material = p.alive ? u.mat : M.wreck; });
        u.label.visible = p.alive;
      }
      u.fire.visible = !!p.burn && p.alive;
      if (u.fire.visible) u.fire.scale.setScalar(34 + Math.sin(performance.now() / 60 + p.x) * 6);
    });
    Object.keys(tanks).forEach(function (id) { if (!seen[id]) tanks[id].visible = false; });

    // Bales: esfera emissiva + halo additiu (sense llums reals)
    while (bullets.length < v.bullets.length) {
      var b = new T.Group(), s = new T.Sprite(M.halo);
      s.scale.set(18, 18, 1);
      b.add(new T.Mesh(G.bullet, M.bullet), s);
      scene.add(b); bullets.push(b);
    }
    bullets.forEach(function (b, i) {
      var d = v.bullets[i];
      b.visible = !!d;
      if (d) b.position.set(d[0], 12, d[1]);
    });

    // Power-ups: octàedres de color que suren i giren (geometria compartida, material per color)
    var pu = v.powerups || [], tt = performance.now() / 1000;
    while (pups.length < pu.length) { var o = new T.Mesh(G.pu, M.bullet); scene.add(o); pups.push(o); }
    pups.forEach(function (o, i) {
      var d = pu[i];
      o.visible = !!d;
      if (!d) return;
      var k = 'b' + d[2];
      o.material = M[k] || (M[k] = new T.MeshBasicMaterial({ color: d[2] }));
      o.position.set(d[0], 12 + Math.sin(tt * 2 + i) * 3, d[1]);
      o.rotation.y = tt * 2;
    });

    // Explosions: creixen i s'esvaeixen en 0,8 s
    var now = performance.now();
    booms = booms.filter(function (e) {
      var k = (now - e.t0) / 800;
      if (k >= 1) { scene.remove(e.core, e.halo); e.core.material.dispose(); e.halo.material.dispose(); return false; }
      e.core.scale.setScalar(4 + k * 26);
      e.core.material.opacity = 1 - k;
      e.halo.scale.setScalar(30 + k * 70);
      e.halo.material.opacity = 1 - k * k;
      return true;
    });

    renderer.render(scene, camera);
  }

  window.TKView3D = { init: init, setMap: setMap, setMyColor: setMyColor, render: render, explode: explode, project: project };
})();
