// Escena Three.js comuna (pantalla i mòbil): terreny, cel cendra, boira, ponts, decorat, avions, bales, anells i tempesta.
// Món: x i z de 0 a 400, y amunt.
(function () {
  var C = THREE.Color;
  var FOG = 0x7a4e33;                 // boira taronja/marró
  var SUN_DIR = new THREE.Vector3(-0.75, 0.22, -0.62).normalize(); // sol baix
  // Biomes: terreny per altura [fang, roca, cim], aigua, boira, cel [baix, mig, dalt], sol, llum [cel, terra, sol], cendra [color, vent, caiguda]
  var BIOMES = {
    cendra: { nom: 'Cendra', t: [0x2f251f, 0x6b5f55, 0xd9d3c9], w: [0x2b3a3c, 0x0d1414], fog: 0x7a4e33, sky: [0x5e3d2b, 0xc4703c, 0x4b4542], sun: 0xff3b22, l: [0xd2ae95, 0x2a201a, 0xff6a3a], a: [0xd8d0c4, 2, -4] },
    desert: { nom: 'Desert', t: [0x8a6a3e, 0xb8925a, 0xe0c48e], w: [0x4a5a48, 0x101810], fog: 0xb08850, sky: [0x9a7448, 0xe0a860, 0x8a7a6a], sun: 0xffb040, l: [0xffe0b0, 0x5a4020, 0xffc070], a: [0xd8b070, 14, -1] },
    neu: { nom: 'Neu', t: [0x4a4e55, 0x8a9098, 0xf2f4f8], w: [0x5a7080, 0x101820], fog: 0xb8c0c8, sky: [0x9aa4ae, 0xd0d6dc, 0x7a8490], sun: 0xffd8c0, l: [0xe8eef8, 0x404650, 0xfff0e0], a: [0xffffff, 3, -7] },
    volca: { nom: 'Volcà', t: [0x1a1412, 0x3a2c26, 0x5a4038], w: [0xff4a10, 0xc02800], fog: 0x5a1e10, sky: [0x3a1208, 0xa0300f, 0x2a1a18], sun: 0xff2a10, l: [0xff9070, 0x200a05, 0xff4020], a: [0xff7a2a, 1, 3] },
    ruines: { nom: 'Ruïnes', t: [0x3a3a3c, 0x6a6a6c, 0xb0b0b0], w: [0x2e3436, 0x0a0c0c], fog: 0x6a6866, sky: [0x585654, 0x9a948c, 0x4a4a4c], sun: 0xffe0c0, l: [0xc8c4c0, 0x2a2a2a, 0xd8d0c8], a: [0xaaaaaa, 3, -3] }
  };

  // Decorat: [geometria (base a y=0), color, opacitat]
  function decorGeo(type) {
    var g, col = 0x777370, op = 1;
    if (type === 'runa') { g = new THREE.BoxGeometry(3, 1.2, 2.5); col = 0x5a5550; }
    else if (type === 'torre') { g = new THREE.BoxGeometry(4, 18, 4); col = 0x48443f; }
    else if (type === 'arbre') { g = new THREE.ConeGeometry(1.4, 7, 5); col = 0x2c241e; }
    else if (type === 'carcassa') { g = new THREE.BoxGeometry(4, 1.5, 2); col = 0x6a3a22; }
    else if (type === 'fum') { g = new THREE.CylinderGeometry(2.5, 3.5, 1, 7); col = 0x1e1916; } // brasa; el fum va a part
    else g = new THREE.BoxGeometry(1.5, 1.5, 1.5); // tipus desconegut: caixa petita
    g.computeBoundingBox();
    g.translate(0, -g.boundingBox.min.y, 0);
    return { g: g, col: col, op: op };
  }

  function smooth(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

  // Cel: esfera amb degradat per vèrtex (sense boira) i un sol vermell
  function paintSky(g, R, pal) {
    var pos = g.attributes.position, cols = [];
    var low = new C(pal[0]), mid = new C(pal[1]), top = new C(pal[2]), c = new C();
    for (var i = 0; i < pos.count; i++) {
      var k = pos.getY(i) / R; // -1..1
      if (k < 0.08) c.copy(low).lerp(mid, smooth(-0.2, 0.08, k));
      else c.copy(mid).lerp(top, smooth(0.08, 0.7, k));
      cols.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  }
  function makeSky(R) {
    var g = new THREE.SphereGeometry(R, 24, 12);
    paintSky(g, R, BIOMES.cendra.sky);
    var sky = new THREE.Group();
    sky.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));
    var sun = new THREE.Mesh(new THREE.CircleGeometry(R * 0.05, 20), new THREE.MeshBasicMaterial({ color: 0xff3b22, fog: false, depthWrite: false }));
    sun.position.copy(SUN_DIR).multiplyScalar(R * 0.95);
    sun.lookAt(0, 0, 0);
    var halo = new THREE.Mesh(new THREE.CircleGeometry(R * 0.13, 24), new THREE.MeshBasicMaterial({ color: 0xff6a3a, transparent: true, opacity: 0.22, fog: false, depthWrite: false }));
    halo.position.copy(SUN_DIR).multiplyScalar(R * 0.96);
    halo.lookAt(0, 0, 0);
    sky.add(halo, sun);
    sky.userData = { g: g, R: R, sun: sun, halo: halo };
    sky.renderOrder = -1;
    return sky;
  }

  function create(canvas, opts) {
    opts = opts || {};
    var far = opts.far || 350;
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    var scene = new THREE.Scene();
    scene.background = new C(FOG);
    scene.fog = new THREE.Fog(FOG, opts.fogNear || 150, opts.fogFar || 350);
    var camera = new THREE.PerspectiveCamera(75, 1, 0.5, far);
    var hemi = new THREE.HemisphereLight(0xd2ae95, 0x2a201a, 0.8);
    scene.add(hemi);
    var sunLight = new THREE.DirectionalLight(0xff6a3a, 0.75);
    sunLight.position.copy(SUN_DIR).multiplyScalar(100);
    scene.add(sunLight);
    var sky = makeSky(far * 0.9);
    scene.add(sky);

    var mapGroup = null, planes = {}, smokes = [], smokeMesh = null;
    var dummy = new THREE.Object3D();
    var world = { scene: scene, camera: camera, renderer: renderer, terrain: null, biome: BIOMES.cendra };
    var ashWind = 2, ashFall = -4;

    world.setMap = function (map) {
      if (mapGroup) {
        scene.remove(mapGroup);
        mapGroup.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      }
      mapGroup = new THREE.Group();
      scene.add(mapGroup);
      smokes = []; smokeMesh = null;
      for (var id in planes) planes[id].userData.fall = null; // ronda nova: cap avió caient
      if (!window.TERRAIN) { console.warn('Falta TERRAIN (shared/terrain.js)'); return; }
      var t = world.terrain = TERRAIN.generate(map.seed);
      var res = t.res || 64, size = t.size || 400;
      // Bioma (desconegut -> cendra): boira, llums, cel i cendra
      var B = world.biome = BIOMES[map.biome || t.biome] || BIOMES.cendra;
      scene.background.set(B.fog); scene.fog.color.set(B.fog);
      hemi.color.set(B.l[0]); hemi.groundColor.set(B.l[1]); sunLight.color.set(B.l[2]);
      paintSky(sky.userData.g, sky.userData.R, B.sky);
      sky.userData.sun.material.color.set(B.sun); sky.userData.halo.material.color.set(B.sun);
      ash.material.color.set(B.a[0]); ashWind = B.a[1]; ashFall = B.a[2];
      var MUD = new C(B.t[0]), ROCK = new C(B.t[1]), ASH = new C(B.t[2]);

      // Terreny: una sola malla; vèrtex (i,j) -> x = i*pas, z = j*pas
      var g = new THREE.PlaneGeometry(size, size, res - 1, res - 1);
      g.rotateX(-Math.PI / 2);
      g.translate(size / 2, 0, size / 2);
      var pos = g.attributes.position, cols = [], c = new C();
      for (var k = 0; k < pos.count; k++) {
        var h = t.h[k];
        pos.setY(k, h);
        c.copy(MUD).lerp(ROCK, smooth(4, 30, h)).lerp(ASH, smooth(34, 56, h));
        var n = 0.92 + 0.16 * (Math.sin(k * 12.9898) * 43758.5453 % 1 + 1) / 2; // variació petita fixa
        cols.push(c.r * n, c.g * n, c.b * n);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      g.computeVertexNormals();
      mapGroup.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })));

      // Aigua del riu: un pla a sobre de l'altura del riu (2); el relleu tapa la resta
      var water = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshLambertMaterial({ color: B.w[0], emissive: B.w[1], transparent: true, opacity: 0.85 }));
      water.rotation.x = -Math.PI / 2;
      water.position.set(size / 2, 2.4, size / 2);
      mapGroup.add(water);

      // Ponts trencats: tauler (y = centre del tauler) i dos pilars fins al terra
      var bridgeMat = new THREE.MeshLambertMaterial({ color: 0x5b5048 });
      (t.bridges || map.bridges || []).forEach(function (b) {
        var br = new THREE.Group();
        br.position.set(b.x, 0, b.z);
        br.rotation.y = -b.angle; // mateix conveni que el yaw
        br.add(new THREE.Mesh(new THREE.BoxGeometry(b.len, 2, b.width), bridgeMat));
        br.children[0].position.y = b.y;
        [-1, 1].forEach(function (s) {
          var d = s * b.len / 3, px = b.x + Math.cos(b.angle) * d, pz = b.z + Math.sin(b.angle) * d;
          var ph = Math.max(1, b.y - TERRAIN.heightAt(t, px, pz));
          var p = new THREE.Mesh(new THREE.BoxGeometry(2, ph, 2), bridgeMat);
          p.position.set(d, b.y - ph / 2, 0);
          br.add(p);
        });
        mapGroup.add(br);
      });

      // Decorat: un InstancedMesh per tipus
      var byType = {};
      (t.decor || []).forEach(function (d) { (byType[d[0]] = byType[d[0]] || []).push(d); });
      Object.keys(byType).forEach(function (type) {
        var list = byType[type], dg = decorGeo(type);
        var mat = new THREE.MeshLambertMaterial({ color: dg.col, transparent: dg.op < 1, opacity: dg.op, depthWrite: dg.op === 1 });
        var im = new THREE.InstancedMesh(dg.g, mat, list.length);
        list.forEach(function (d, i) {
          dummy.position.set(d[1], TERRAIN.heightAt(t, d[1], d[2]), d[2]);
          dummy.rotation.set(0, d[3] || 0, 0);
          dummy.scale.setScalar(d[4] || 1);
          dummy.updateMatrix();
          im.setMatrixAt(i, dummy.matrix);
        });
        im.instanceMatrix.needsUpdate = true;
        im.frustumCulled = false;
        mapGroup.add(im);
      });

      // Columnes de fum del decor "fum": 6 bufades per columna que pugen en bucle (s'animen a render)
      smokes = (byType.fum || []).map(function (d) { return [d[1], TERRAIN.heightAt(t, d[1], d[2]), d[2], d[4] || 1]; });
      if (smokes.length) {
        smokeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5),
          new THREE.MeshLambertMaterial({ color: 0x2b2522, transparent: true, opacity: 0.4, depthWrite: false }), smokes.length * 6);
        smokeMesh.frustumCulled = false;
        mapGroup.add(smokeMesh);
      }
    };
    function animSmoke(t) {
      if (!smokeMesh) return;
      var n = 0;
      smokes.forEach(function (s, i) {
        for (var k = 0; k < 6; k++, n++) {
          var ph = (t * 0.12 + k / 6 + i * 0.37) % 1, sc = s[3];
          dummy.position.set(s[0] + ph * 12 * sc + Math.sin(ph * 4 + i) * 2, s[1] + 2 + ph * 40 * sc, s[2] + ph * 4 * sc);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar((1.5 + ph * 6) * sc);
          dummy.updateMatrix();
          smokeMesh.setMatrixAt(n, dummy.matrix);
        }
      });
      smokeMesh.instanceMatrix.needsUpdate = true;
    }

    // Avions: crea i col·loca. En morir (alive passa a 0) cau amb foc i fum fins al terra (màx. 4 s) i llavors s'amaga.
    world.updatePlanes = function (list) {
      var seen = {}, now = performance.now();
      (list || []).forEach(function (p) {
        var o = planes[p.id];
        if (!o) { o = planes[p.id] = ACPlane.create(p.color); scene.add(o); }
        seen[p.id] = true;
        var u = o.userData;
        if (p.alive === true || p.alive === 1) {
          u.fall = null; u.alive = true;
          u.yaw = p.yaw; u.pitch = p.pitch; u.roll = p.roll;
          o.visible = true;
          ACPlane.setPose(o, p.x, p.y, p.z, p.yaw, p.pitch, p.roll);
          ACPlane.setFlags(o, p.flags);
          return;
        }
        if (u.alive) { // acaba de morir: la caiguda surt de l'última pose i velocitat
          u.alive = false;
          var cp = Math.cos(u.pitch);
          u.fall = { at: now, last: now, x: o.position.x, y: o.position.y, z: o.position.z, yaw: u.yaw, pitch: u.pitch, roll: u.roll,
            vx: Math.cos(u.yaw) * cp * 40, vy: Math.sin(u.pitch) * 40, vz: Math.sin(u.yaw) * cp * 40 };
        }
        var f = u.fall;
        if (f) {
          var dt = Math.min(0.1, (now - f.last) / 1000);
          f.last = now;
          f.vy -= 30 * dt;
          f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
          f.roll += 5 * dt; f.pitch = Math.max(-1.2, f.pitch - 1.2 * dt);
          var ground = world.terrain ? TERRAIN.heightAt(world.terrain, f.x, f.z) : 0;
          if (f.y <= ground + 1 || now - f.at > 4000) u.fall = f = null;
        }
        o.visible = !!f;
        if (f) { ACPlane.setPose(o, f.x, f.y, f.z, f.yaw, f.pitch, f.roll); ACPlane.setFlags(o, 1); }
      });
      for (var id in planes) if (!seen[id]) { planes[id].visible = false; planes[id].userData.fall = null; }
    };
    world.planeObject = function (id) { return planes[id] || null; };

    // Bales: esferes brillants amb InstancedMesh (count = bales vives)
    var MAXB = 256, dummyB = new THREE.Object3D();
    var bullets = new THREE.InstancedMesh(new THREE.SphereGeometry(0.6, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffe680, fog: false }), MAXB);
    bullets.frustumCulled = false;
    bullets.count = 0;
    scene.add(bullets);
    world.updateBullets = function (b) {
      b = b || [];
      var n = Math.min(b.length, MAXB);
      for (var i = 0; i < n; i++) {
        dummyB.position.set(b[i][0], b[i][1], b[i][2]);
        dummyB.updateMatrix();
        bullets.setMatrixAt(i, dummyB.matrix);
      }
      bullets.count = n;
      bullets.instanceMatrix.needsUpdate = true;
    };

    // Anells: piscina de tors, color segons el tipus
    var ringGeo = new THREE.TorusGeometry(5, 0.5, 6, 24), ringMats = {}, rings = [];
    world.updateRings = function (r) {
      r = r || [];
      var t = performance.now() / 1000, RC = (window.AC_COLORS && AC_COLORS.rings) || {};
      for (var i = 0; i < Math.max(r.length, rings.length); i++) {
        if (i >= r.length) { rings[i].visible = false; continue; }
        if (!rings[i]) { rings[i] = new THREE.Mesh(ringGeo); scene.add(rings[i]); }
        var type = r[i][4], m = rings[i];
        m.material = ringMats[type] = ringMats[type] || new THREE.MeshBasicMaterial({ color: RC[type] || '#ffffff' });
        m.visible = true;
        m.position.set(r[i][1], r[i][2], r[i][3]);
        m.rotation.y = t + i;
      }
    };

    // Tempesta: cilindre de cendra fosca sense tapa (z = [cx, cz, radi] | null)
    var storm = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x241a14, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }));
    storm.visible = false;
    scene.add(storm);
    world.updateStorm = function (z) {
      storm.visible = !!z;
      if (!z) return;
      storm.scale.set(z[2], 170, z[2]);
      storm.position.set(z[0], 85, z[1]);
    };

    // Cendra que cau: punts fixos al món que es repeteixen en una caixa davant de la càmera (opts: ash, ashBox, ashSize)
    var ASH_N = opts.ash || 250, ASH_B = opts.ashBox || 140;
    var ashBase = new Float32Array(ASH_N * 3), ashPos = new Float32Array(ASH_N * 3);
    for (var a = 0; a < ASH_N * 3; a++) ashBase[a] = Math.random() * ASH_B;
    var ashGeo = new THREE.BufferGeometry();
    ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPos, 3));
    var dot = document.createElement('canvas'); // flocs rodons i suaus en lloc de quadrats
    dot.width = dot.height = 16;
    var dg = dot.getContext('2d'), grad = dg.createRadialGradient(8, 8, 0, 8, 8, 8);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    dg.fillStyle = grad;
    dg.fillRect(0, 0, 16, 16);
    var ash = new THREE.Points(ashGeo, new THREE.PointsMaterial({ color: 0xd8d0c4, size: opts.ashSize || 0.5, map: new THREE.CanvasTexture(dot), transparent: true, opacity: 0.8, depthWrite: false }));
    ash.frustumCulled = false;
    scene.add(ash);
    var wrap = function (v) { return ((v % ASH_B) + ASH_B) % ASH_B; };
    var ashC = new THREE.Vector3();
    function animAsh(dt) {
      // Caixa centrada una mica davant de la càmera: cap floc darrere ni enganxat a l'objectiu
      camera.getWorldDirection(ashC);
      var c = ashC.multiplyScalar(ASH_B * 0.55).add(camera.position), o = [c.x - ASH_B / 2, c.y - ASH_B / 2, c.z - ASH_B / 2];
      for (var i = 0; i < ASH_N * 3; i += 3) {
        ashBase[i] += ashWind * dt; ashBase[i + 1] += ashFall * dt; // vent i caiguda segons el bioma
        for (var j = 0; j < 3; j++) ashPos[i + j] = o[j] + wrap(ashBase[i + j] - o[j]);
      }
      ashGeo.attributes.position.needsUpdate = true;
    }

    // Rei del cel: zona daurada (h = [cx, cy, cz, radi], cilindre de 50 u d'alt) amb anells que pugen
    var zone = new THREE.Group(), ZH = 50;
    var zoneMat = new THREE.MeshBasicMaterial({ color: 0xffcc33, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
    zone.add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, ZH, 40, 1, true), zoneMat));
    var zr = new THREE.TorusGeometry(1, 0.012, 4, 40);
    zr.rotateX(Math.PI / 2);
    for (var zi = 0; zi < 3; zi++) zone.add(new THREE.Mesh(zr, new THREE.MeshBasicMaterial({ color: 0xffdd66, transparent: true, opacity: 0.7 })));
    zone.visible = false;
    scene.add(zone);
    world.updateZone = function (h) {
      zone.visible = !!(h && h.length >= 4);
      if (!zone.visible) return;
      zone.position.set(h[0], h[1], h[2]);
      zone.children[0].scale.set(h[3], 1, h[3]);
      var t = performance.now() / 1000;
      for (var i = 1; i < zone.children.length; i++) {
        var r = zone.children[i];
        r.scale.setScalar(h[3]);
        r.position.y = (((t * 0.3 + i / 3) % 1) - 0.5) * ZH;
      }
    };

    world.resize = function () {
      var w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    var lastT = performance.now();
    world.render = function () {
      var now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000);
      lastT = now;
      animAsh(dt);
      animSmoke(now / 1000);
      sky.position.copy(camera.position); // el cel segueix la càmera
      renderer.render(scene, camera);
    };
    world.resize();
    return world;
  }

  window.ACScene = { create: create, BIOMES: BIOMES };
})();
