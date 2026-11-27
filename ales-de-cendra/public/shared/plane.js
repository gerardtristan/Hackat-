// Avió low-poly d'Ales de Cendra (pantalla i mòbil). Morro a +x, amunt +y, ales al llarg de z.
(function () {
  var PUFFS = 6;  // bufades de fum per avió (reutilitzades: es mouen en bucle cap enrere)
  var G = null, M = null; // geometries i materials compartits (es creen la primera vegada)
  function shared() {
    if (G) return;
    var cone = function (r, h, dir) { var g = new THREE.ConeGeometry(r, h, 6); g.rotateZ(-dir * Math.PI / 2); return g; };
    var trail = new THREE.BoxGeometry(1, 0.18, 0.18);
    trail.translate(-0.5, 0, 0); // creix cap a -x en escalar x
    G = {
      body: new THREE.BoxGeometry(5, 0.9, 0.9),
      nose: cone(0.45, 1.2, 1),
      cabin: new THREE.BoxGeometry(1.2, 0.5, 0.6),
      wing: new THREE.BoxGeometry(1.3, 0.15, 6),
      stab: new THREE.BoxGeometry(0.8, 0.1, 2.4),
      fin: new THREE.BoxGeometry(0.9, 1.1, 0.12),
      fire: cone(0.5, 2, -1), // punta a -x
      puff: new THREE.SphereGeometry(0.7, 6, 4),
      shield: new THREE.SphereGeometry(4, 14, 10),
      trail: trail
    };
    M = {
      dark: new THREE.MeshLambertMaterial({ color: 0x2b2e33 }),
      glass: new THREE.MeshLambertMaterial({ color: 0x1a2630, emissive: 0x0c1a22 }),
      fire: new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.9 }),
      smoke: new THREE.MeshLambertMaterial({ color: 0x1c1a19, transparent: true, opacity: 0.55, depthWrite: false }),
      steam: new THREE.MeshLambertMaterial({ color: 0xeeeae2, emissive: 0x555350, transparent: true, opacity: 0.6, depthWrite: false }),
      shield: new THREE.MeshBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0.22, depthWrite: false }),
      trail: new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.55, depthWrite: false })
    };
  }

  function mesh(g, m, x, y, z) { var o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; }

  function create(color) {
    shared();
    var paint = new THREE.MeshLambertMaterial({ color: color || '#cccccc' });
    var obj = new THREE.Group();
    var body = new THREE.Group(); // el que parpelleja amb la invulnerabilitat
    body.add(mesh(G.body, paint, 0, 0, 0), mesh(G.nose, M.dark, 3.1, 0, 0), mesh(G.cabin, M.glass, 0.8, 0.6, 0),
      mesh(G.wing, paint, 0.4, 0, 0), mesh(G.stab, paint, -2.2, 0.1, 0), mesh(G.fin, paint, -2.2, 0.6, 0));
    var flame = mesh(G.fire, M.fire, -3.4, 0, 0);
    var puffs = new THREE.Group(); // fum negre (crema) o núvol blanc (apagant)
    for (var i = 0; i < PUFFS; i++) puffs.add(new THREE.Mesh(G.puff, M.smoke));
    var shield = new THREE.Mesh(G.shield, M.shield);
    var turbo = new THREE.Group(); // estela a les puntes de les ales
    turbo.add(mesh(G.trail, M.trail, 0.2, 0, 3), mesh(G.trail, M.trail, 0.2, 0, -3));
    flame.visible = puffs.visible = shield.visible = turbo.visible = false;
    obj.add(body, flame, puffs, shield, turbo);
    obj.userData = { body: body, flame: flame, puffs: puffs, shield: shield, turbo: turbo, paint: paint };
    return obj;
  }

  // yaw creix girant a la dreta (+x cap a +z); pitch>0 morro amunt; roll>0 ala dreta (+z) avall
  function setPose(obj, x, y, z, yaw, pitch, roll) {
    obj.position.set(x, y, z);
    obj.rotation.set(roll, -yaw, pitch, 'YZX');
  }

  // flags: 1 crema, 2 escut, 4 turbo, 16 apagant, 32 invulnerable (parpelleig)
  function setFlags(obj, flags) {
    var u = obj.userData, t = performance.now() / 1000;
    flags = flags | 0;
    var burning = !!(flags & 1), steam = !!(flags & 16);
    u.flame.visible = burning && !steam;
    if (u.flame.visible) u.flame.scale.set(0.8 + Math.random() * 0.5, 1, 1);
    u.puffs.visible = burning || steam;
    if (u.puffs.visible) {
      var mat = steam ? M.steam : M.smoke;
      for (var i = 0; i < PUFFS; i++) {
        var p = u.puffs.children[i], ph = (t * 1.3 + i / PUFFS) % 1;
        p.material = mat;
        p.position.set(-3.6 - ph * 14, ph * 2.5, 0);
        p.scale.setScalar(0.6 + ph * (steam ? 3 : 2.2));
      }
    }
    u.shield.visible = !!(flags & 2);
    if (u.shield.visible) u.shield.scale.setScalar(1 + 0.04 * Math.sin(t * 6));
    u.turbo.visible = !!(flags & 4);
    if (u.turbo.visible) u.turbo.children.forEach(function (c) { c.scale.x = 6 + Math.random() * 3; });
    u.body.visible = !(flags & 32) || Math.floor(t * 8) % 2 === 0;
  }

  window.ACPlane = { create: create, setPose: setPose, setFlags: setFlags };
})();
