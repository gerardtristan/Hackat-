// ============================================================
//  Efectos de partículas: chispas, humo/polvo, explosiones y clima
// ============================================================
import * as THREE from 'three';

export const rnd = (a, b) => a + Math.random() * (b - a);

export function makeSoftTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.4, 'rgba(255,255,255,.6)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const softTex = makeSoftTex();

export class Sparks {
  constructor(scene, n, size = 0.45) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3).fill(-999); this.col = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3); this.base = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.grav = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ size, map: softTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.points.frustumCulled = false; scene.add(this.points);
  }
  spawn(x, y, z, vx, vy, vz, life, c, grav = 12) {
    const i = this.i = (this.i + 1) % this.n, j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.base[j] = c.r; this.base[j + 1] = c.g; this.base[j + 2] = c.b;
    this.life[i] = this.max[i] = life; this.grav[i] = grav;
  }
  burst(x, y, z, count, speed, life, c, grav = 12) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2;
      this.spawn(x, y, z, Math.cos(a) * Math.cos(e) * speed * rnd(0.3, 1), Math.sin(e) * speed * rnd(0.3, 1), Math.sin(a) * Math.cos(e) * speed * rnd(0.3, 1), life * rnd(0.5, 1), c, grav);
    }
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      const j = i * 3; this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      this.vel[j + 1] -= this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] = Math.max(0.05, this.pos[j + 1] + this.vel[j + 1] * dt); this.pos[j + 2] += this.vel[j + 2] * dt;
      this.col[j] = this.base[j] * k; this.col[j + 1] = this.base[j + 1] * k; this.col[j + 2] = this.base[j + 2] * k;
      if (this.life[i] <= 0) this.pos[j + 1] = -999;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

export class Smoke {
  constructor(scene, n) {
    this.items = []; this.i = 0;
    for (let k = 0; k < n; k++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; scene.add(s);
      this.items.push({ s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, size: 1, op: 0.4 });
    }
  }
  spawn(x, y, z, color, size, life, op = 0.4, spread = 1) {
    const it = this.items[this.i = (this.i + 1) % this.items.length];
    it.s.position.set(x, y, z); it.s.material.color.set(color); it.s.visible = true;
    Object.assign(it, { life, max: life, size, op, vx: rnd(-1, 1) * spread, vy: rnd(0.8, 1.8), vz: rnd(-1, 1) * spread });
  }
  update(dt) {
    for (const it of this.items) {
      if (it.life <= 0) continue;
      it.life -= dt; const k = Math.max(0, it.life / it.max);
      it.s.position.x += it.vx * dt; it.s.position.y += it.vy * dt; it.s.position.z += it.vz * dt;
      const sc = it.size * (1 + (1 - k) * 2.2); it.s.scale.set(sc, sc, sc);
      it.s.material.opacity = it.op * k;
      if (it.life <= 0) it.s.visible = false;
    }
  }
}

// Clima: nieve que cae o brasas que suben, siempre alrededor de la cámara
export class Weather {
  constructor(scene, kind, n = 1500) {
    this.kind = kind; this.n = n;
    this.pos = new Float32Array(n * 3); this.spd = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.pos[i * 3] = rnd(-80, 80); this.pos[i * 3 + 1] = rnd(0, 50); this.pos[i * 3 + 2] = rnd(-80, 80); this.spd[i] = rnd(0.6, 1.4); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const snow = kind === 'snow';
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: snow ? 0.35 : 0.5, map: softTex, transparent: true, depthWrite: false,
      color: snow ? 0xffffff : 0xff7a2a, blending: snow ? THREE.NormalBlending : THREE.AdditiveBlending, toneMapped: !snow ? false : true, opacity: snow ? 0.9 : 1
    }));
    this.points.frustumCulled = false; scene.add(this.points);
  }
  update(dt, cx, cz, t) {
    const p = this.pos, snow = this.kind === 'snow';
    for (let i = 0; i < this.n; i++) {
      const j = i * 3;
      if (snow) { p[j + 1] -= 4 * this.spd[i] * dt; p[j] += Math.sin(t * 0.001 + i) * 0.6 * dt; }
      else { p[j + 1] += 3 * this.spd[i] * dt; p[j] += Math.sin(t * 0.002 + i) * 1.2 * dt; }
      if (p[j + 1] < 0) p[j + 1] += 50; if (p[j + 1] > 50) p[j + 1] -= 50;
      if (p[j] - cx > 80) p[j] -= 160; if (p[j] - cx < -80) p[j] += 160;
      if (p[j + 2] - cz > 80) p[j + 2] -= 160; if (p[j + 2] - cz < -80) p[j + 2] += 160;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

// Onda expansiva + bola de fuego para las explosiones
export class Blasts {
  constructor(scene, n = 8) {
    this.items = [];
    for (let i = 0; i < n; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.2, 40), new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2;
      const ball = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xff7a20, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      ring.visible = ball.visible = false; scene.add(ring, ball);
      this.items.push({ ring, ball, t: 1, color: new THREE.Color() });
    }
    this.i = 0;
  }
  spawn(x, y, z, color = 0xff7a20, size = 1) {
    const it = this.items[this.i = (this.i + 1) % this.items.length];
    it.t = 0; it.size = size; it.ring.position.set(x, 0.15, z); it.ball.position.set(x, y + 1, z);
    it.ring.material.color.set(color); it.ball.material.color.set(color);
    it.ring.visible = it.ball.visible = true;
  }
  update(dt) {
    for (const it of this.items) {
      if (it.t >= 1) continue;
      it.t = Math.min(1, it.t + dt * 1.8);
      const e = 1 - Math.pow(1 - it.t, 3);
      it.ring.scale.setScalar(1 + e * 9 * it.size); it.ring.material.opacity = 1 - it.t;
      it.ball.scale.setScalar((2 + e * 7) * it.size); it.ball.material.opacity = Math.max(0, 1 - it.t * 1.6);
      if (it.t >= 1) it.ring.visible = it.ball.visible = false;
    }
  }
}
