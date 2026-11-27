// ============================================================
//  Objetos: turbo, misil teledirigido, bola rebotante, aceite y escudo
//  Cada dispositivo simula los proyectiles; el impacto lo decide
//  el dispositivo dueño del kart golpeado y lo comunica a los demás.
// ============================================================
import * as THREE from 'three';
import { SAMPLES } from './tracks.js';
import { rnd } from './fx.js';

export const ITEMS = {
  turbo: { icon: '⚡', name: 'Turbo' },
  missile: { icon: '🚀', name: 'Misil' },
  ball: { icon: '🟢', name: 'Bola' },
  oil: { icon: '🛢️', name: 'Aceite' },
  shield: { icon: '🛡️', name: 'Escudo' }
};

// Probabilidades según la posición: los últimos reciben objetos más potentes
export function rollItem(rank, total) {
  const r = total <= 1 ? 0.5 : (rank - 1) / (total - 1);
  const table = r < 0.34 ? { oil: 35, ball: 35, shield: 25, turbo: 5 }
    : r > 0.67 ? { missile: 40, turbo: 40, ball: 10, shield: 10 }
      : { ball: 30, missile: 20, turbo: 25, oil: 15, shield: 10 };
  let x = Math.random() * 100;
  for (const [k, w] of Object.entries(table)) { if ((x -= w) < 0) return k; }
  return 'turbo';
}

// textura de mancha de aceite con reflejo irisado
const OIL_TEX = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0)'; g.fillRect(0, 0, 256, 256);
  g.beginPath(); for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.2) { const r = 105 + Math.sin(a * 5) * 12 + Math.sin(a * 3) * 8; g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); } g.closePath();
  g.fillStyle = '#050608'; g.fill(); g.save(); g.clip();
  const grd = g.createLinearGradient(40, 40, 220, 220); ['#ff00aa', '#00e5ff', '#ffee00', '#7c4dff', '#00e676'].forEach((cc, i) => grd.addColorStop(i / 4, cc));
  g.globalAlpha = 0.28; g.fillStyle = grd; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(128 + Math.sin(i) * 30, 128 + Math.cos(i * 2) * 30, 70 - i * 9, 30, i, 0, Math.PI * 2); g.fill(); }
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const C = { flame: new THREE.Color(0xff6a1f), yellow: new THREE.Color(0xfff3a0), green: new THREE.Color(0x4cff7a), blue: new THREE.Color(0x66ccff), red: new THREE.Color(0xff3030) };

export class ItemSystem {
  constructor(scene, track, fx, hooks) {
    this.scene = scene; this.track = track; this.fx = fx; this.hooks = hooks; // hooks: { send(evt), getRacer(id), sfx(name) }
    this.objs = new Map(); this.counter = 0;
    this.geo = {
      missile: (() => { const g = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.6, 12).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd32f2f, metalness: 0.5, roughness: 0.3 })); const tip = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.6, 12).rotateX(Math.PI / 2).translate(0, 0, 1.1), new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.6, roughness: 0.3 })); const fins = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.4).translate(0, 0, -0.6), new THREE.MeshStandardMaterial({ color: 0x222222 })); const fins2 = fins.clone(); fins2.rotation.z = Math.PI / 2; const glow = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff7a20, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); glow.scale.setScalar(1.6); glow.position.z = -1.1; g.add(body, tip, fins, fins2, glow); g.traverse(o => o.castShadow = true); return g; }),
      ball: () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 14), new THREE.MeshPhysicalMaterial({ color: 0x1faa4a, roughness: 0.15, clearcoat: 1, emissive: 0x0a3a18 })); m.castShadow = true; return m; },
      oil: () => {
        const m = new THREE.Mesh(new THREE.CircleGeometry(2.4, 32), new THREE.MeshStandardMaterial({ map: OIL_TEX, color: 0xffffff, roughness: 0.02, metalness: 0.8, transparent: true, polygonOffset: true, polygonOffsetFactor: -30, polygonOffsetUnits: -60 }));
        m.rotation.x = -Math.PI / 2; m.position.y = 0.07; m.userData.oil = true; return m;
      }
    };
  }

  // Usa el objeto que lleva el kart `r`. Devuelve el evento para enviar a la red (o null).
  use(r, ranking) {
    const item = r.item; if (!item) return null;
    r.item = null;
    const fx = Math.sin(r.rot), fz = Math.cos(r.rot);
    if (item === 'turbo') { r.boost = Math.max(r.boost, 1.6); this.hooks.sfx('turbo', r); return null; }
    if (item === 'shield') { r.shield = 6; this.hooks.sfx('shield', r); return null; }
    const id = r.id + ':' + (++this.counter);
    let evt;
    if (item === 'missile') {
      const myPos = ranking.indexOf(r.id);
      const target = myPos > 0 ? ranking[myPos - 1] : null;
      evt = { ev: 'missile', id, owner: r.id, x: r.x + fx * 3, z: r.z + fz * 3, rot: r.rot, idx: r.idx, target };
    } else if (item === 'ball') {
      evt = { ev: 'ball', id, owner: r.id, x: r.x + fx * 3, z: r.z + fz * 3, rot: r.rot, idx: r.idx };
    } else if (item === 'oil') {
      evt = { ev: 'oil', id, owner: r.id, x: r.x - fx * 3.5, z: r.z - fz * 3.5, rot: r.rot, idx: r.idx };
    }
    this.spawn(evt);
    this.hooks.sfx('launch', r);
    return evt;
  }

  spawn(e) {
    if (this.objs.has(e.id)) return;
    const mesh = this.geo[e.ev]();
    mesh.position.set(e.x, e.ev === 'oil' ? 0.07 : 0.8, e.z);
    this.scene.add(mesh);
    const o = { ...e, mesh, life: e.ev === 'oil' ? 45 : e.ev === 'missile' ? 12 : 8, age: 0, speed: e.ev === 'missile' ? 70 : 66, dx: Math.sin(e.rot), dz: Math.cos(e.rot), idx: e.idx ?? this.track.nearest(e.x, e.z) };
    this.objs.set(e.id, o);
  }

  remove(id, explode = true) {
    const o = this.objs.get(id); if (!o) return;
    this.objs.delete(id); this.scene.remove(o.mesh);
    if (explode && o.ev !== 'oil') { if (this.fx.blasts) this.fx.blasts.spawn(o.mesh.position.x, 0.5, o.mesh.position.z, o.ev === 'ball' ? 0x66ff99 : 0xff7a20, o.ev === 'missile' ? 1.2 : 0.8); this.fx.sparks.burst(o.mesh.position.x, 1, o.mesh.position.z, 60, 16, 0.7, o.ev === 'ball' ? C.green : C.flame); this.fx.smoke.spawn(o.mesh.position.x, 1.2, o.mesh.position.z, 0x555555, 3, 1.2, 0.6, 3); this.hooks.sfx('explode', o.mesh.position); }
  }

  clear() { for (const id of [...this.objs.keys()]) this.remove(id, false); }

  // owned: karts que simula este dispositivo (para decidir impactos)
  update(dt, owned) {
    const tr = this.track;
    for (const o of [...this.objs.values()]) {
      o.age += dt; o.life -= dt;
      if (o.life <= 0) { this.remove(o.id, o.ev !== 'oil'); continue; }
      if (o.ev === 'ball') {
        o.mesh.position.x += o.dx * o.speed * dt; o.mesh.position.z += o.dz * o.speed * dt;
        o.idx = tr.nearest(o.mesh.position.x, o.mesh.position.z, o.idx, 30);
        const lat = tr.lateral(o.mesh.position.x, o.mesh.position.z, o.idx), lim = tr.WALL - 0.8;
        if (Math.abs(lat) > lim) { // rebote en el muro
          const r = tr.rights[o.idx], d = o.dx * r.x + o.dz * r.z;
          o.dx -= 2 * d * r.x; o.dz -= 2 * d * r.z;
          o.mesh.position.x -= r.x * (Math.abs(lat) - lim) * Math.sign(lat); o.mesh.position.z -= r.z * (Math.abs(lat) - lim) * Math.sign(lat);
          this.fx.sparks.burst(o.mesh.position.x, 0.8, o.mesh.position.z, 10, 8, 0.3, C.green);
        }
        o.mesh.rotation.x += o.speed * dt / 0.75;
        if (Math.random() < 0.6) this.fx.sparks.spawn(o.mesh.position.x, 0.4, o.mesh.position.z, rnd(-1, 1), rnd(0.5, 2), rnd(-1, 1), 0.35, C.green, 2);
      } else if (o.ev === 'missile') {
        // sigue la pista y, cerca del objetivo, va directo a por él
        o.idx = tr.nearest(o.mesh.position.x, o.mesh.position.z, o.idx, 30);
        let aim = tr.point(o.idx + 12);
        const tgt = o.target && this.hooks.getRacer(o.target);
        if (tgt && Math.hypot(tgt.x - o.mesh.position.x, tgt.z - o.mesh.position.z) < 40) aim = tgt;
        const want = Math.atan2(aim.x - o.mesh.position.x, aim.z - o.mesh.position.z), cur = Math.atan2(o.dx, o.dz);
        let d = ((want - cur + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        const nr = cur + THREE.MathUtils.clamp(d, -5 * dt, 5 * dt);
        o.dx = Math.sin(nr); o.dz = Math.cos(nr);
        o.mesh.position.x += o.dx * o.speed * dt; o.mesh.position.z += o.dz * o.speed * dt;
        o.mesh.position.y = 1 + Math.sin(o.age * 10) * 0.08;
        o.mesh.rotation.y = nr;
        if (Math.random() < 0.9) this.fx.sparks.spawn(o.mesh.position.x - o.dx, 1, o.mesh.position.z - o.dz, -o.dx * 6 + rnd(-1, 1), rnd(0, 1), -o.dz * 6 + rnd(-1, 1), 0.25, C.flame.clone().lerp(C.yellow, Math.random()), 0);
        if (Math.random() < 0.3) this.fx.smoke.spawn(o.mesh.position.x - o.dx * 2, 1, o.mesh.position.z - o.dz * 2, 0xbbbbbb, 0.8, 0.6, 0.3, 0.3);
      }
      if (o.ev !== 'missile' && tr.isVoidXZ(o.mesh.position.x, o.mesh.position.z)) { this.remove(o.id, false); continue; } // cae al vacío
      if (o.ev === 'oil') { o.mesh.rotation.z += dt * 0.15; const s = Math.min(1, o.age * 3); o.mesh.scale.set(s, s, 1); }
      // impactos contra los karts que simula este dispositivo
      const rad = o.ev === 'oil' ? 2.4 : 2.0;
      for (const r of owned) {
        if (r.finished) continue;
        if (o.owner === r.id && o.age < (o.ev === 'oil' ? 1.5 : 0.5)) continue;
        if ((r.y || 0) > (o.ev === 'oil' ? 0.6 : 2.5)) continue; // por encima, en el aire, no te da
        if (Math.hypot(r.x - o.mesh.position.x, r.z - o.mesh.position.z) < rad) {
          const spun = r.hit();
          this.hooks.sfx(spun ? 'hit' : 'shieldBreak', r);
          if (this.hooks.onHit) this.hooks.onHit(o.owner, r.id, o.ev, spun);
          this.hooks.send({ ev: 'hit', id: o.id, victim: r.id });
          this.remove(o.id, o.ev !== 'oil');
          break;
        }
      }
    }
  }
}
