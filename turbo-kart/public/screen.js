// ============================================================
//  TURBO KART · Pantalla del projector (/screen)
//  Escena 3D, karts remots interpolats, objectes i càmeres (auto, seguir, aèria).
//  Lògica copiada de game.js (no s'importa ni es modifica).
// ============================================================
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildTrack } from './js/tracks.js';
import { buildWorld } from './js/world.js';
import { makeKart, makeTag, animateKart } from './js/kart.js';
import { Sparks, Smoke, Blasts, rnd } from './js/fx.js';
import { ItemSystem } from './js/items.js';
import * as ui from './screen/ui.js';

const lerpAngle = (a, b, t) => a + ((((b - a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = ms => { if (ms == null) return '—'; const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, x = Math.floor(ms % 1000); return `${m}:${String(s).padStart(2, '0')}.${String(x).padStart(3, '0')}`; };

// ---------- Estat ----------
let track = null, world = null, fx = null, items = null, trackIndex = -1;
let ws = null, code = new URLSearchParams(location.search).get('code')?.toUpperCase() || null, watching = false;
const race = { state: 'lobby', players: new Map(), ranking: [], goAt: 0, startTime: 0, lastCount: 0 };
const remotes = new Map(); // id -> { kart, x, z, rot, tx, tz, trot, ..., passed }

ui.initUI({
  onStart: () => send({ type: 'start' }),
  onSetTrack: i => send({ type: 'setTrack', track: i }),
  onBackToLobby: () => send({ type: 'backToLobby' }),
  onFollow: id => follow(id)
});

// ============================================================
//  Render (igual que el joc: ACES, ombres PCFSoft, bloom, qualitat adaptativa)
// ============================================================
{
  let ok = false; try { ok = !!document.createElement('canvas').getContext('webgl2'); } catch { }
  if (!ok) { ui.setStatus('Aquest navegador no té WebGL 2. Obre /screen amb Chrome, Edge o Firefox actualitzats.'); throw new Error('WebGL2 no disponible'); }
}
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.5, 6000);
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(new THREE.Scene(), camera);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.55, 0.85);
composer.addPass(renderPass); composer.addPass(bloom); composer.addPass(new OutputPass());
let useBloom = true;
const QUALITY = [
  { pr: Math.min(devicePixelRatio, 2), bloom: true, shadow: 2048, shadowEvery: 1 },
  { pr: Math.min(devicePixelRatio, 1.5), bloom: true, shadow: 2048, shadowEvery: 1 },
  { pr: Math.min(devicePixelRatio, 1.25), bloom: false, shadow: 1024, shadowEvery: 2 },
  { pr: 1, bloom: false, shadow: 1024, shadowEvery: 2 },
  { pr: 0.8, bloom: false, shadow: 512, shadowEvery: 3 }
];
const quality = { level: 1, acc: 0, frames: 0, good: 0 }; // projector: no tàctil, nivell 1
function applyQuality() {
  const q = QUALITY[quality.level];
  renderer.setPixelRatio(q.pr); composer.setPixelRatio(q.pr); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  useBloom = q.bloom;
  if (world) { const L = world.sunLight; if (L.shadow.mapSize.x !== q.shadow) { L.shadow.mapSize.set(q.shadow, q.shadow); if (L.shadow.map) { L.shadow.map.dispose(); L.shadow.map = null; } } }
}
function monitorQuality(dt) {
  quality.acc += dt; quality.frames++;
  if (quality.acc < 2) return;
  const fps = quality.frames / quality.acc; quality.acc = 0; quality.frames = 0;
  if (fps < 48 && quality.level < QUALITY.length - 1) { quality.level++; quality.good = 0; applyQuality(); }
  else if (fps > 59) { if (++quality.good >= 4 && quality.level > 0) { quality.level--; quality.good = -6; applyQuality(); } }
}
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });

// ============================================================
//  Circuit, karts i efectes
// ============================================================
function loadTrack(i) {
  if (world && trackIndex === i) return;
  if (items) items.clear();
  if (world) world.dispose();
  remotes.clear();
  trackIndex = i;
  track = buildTrack(i);
  world = buildWorld(track, renderer, { lowEnd: false });
  fx = { sparks: new Sparks(world.scene, 1100), smoke: new Smoke(world.scene, 60), blasts: new Blasts(world.scene) };
  // sense karts propis: els projectils es mouen però mai decideixen impactes
  items = new ItemSystem(world.scene, track, fx, { send: () => { }, getRacer: id => remotes.get(id) || null, sfx: () => { }, onHit: () => { } });
  renderPass.scene = world.scene;
  bloom.strength = world.theme.bloom; bloom.threshold = world.theme.night ? 0.55 : 0.9;
  applyQuality();
  findCorners();
  cam.shot = null; cam.corner = 0;
}

function clearKarts() {
  for (const r of remotes.values()) world.scene.remove(r.kart.group);
  remotes.clear(); if (items) items.clear();
}

// com la branca "remot" de spawnRacers() del joc
function addRemote(p) {
  const g = track.gridPos(p.slot | 0);
  const kart = makeKart(p.color, { model: p.model | 0, char: p.char | 0, lights: !!world.theme.night });
  kart.group.add(makeTag(p.name, p.color)); world.scene.add(kart.group);
  const r = { id: p.id, kart, y: 0, ty: 0, air: 0, glide: 0, trick: 0, item: null, x: g.x, z: g.z, rot: g.rot, tx: g.x, tz: g.z, trot: g.rot, speed: 0, steer: 0, drift: 0, boost: 0, spin: 0, spinAng: 0, shield: 0, passed: 0, finished: false, idx: g.idx };
  remotes.set(p.id, r); animateKart(kart, { ...r, driftDir: 0 }, 0.016);
  return r;
}

const _c = new THREE.Color(), C_BLUE = new THREE.Color(0x4fc3ff), C_ORANGE = new THREE.Color(0xff8a1f), C_YELLOW = new THREE.Color(0xfff3a0), C_FLAME = new THREE.Color(0xff5a1f);
function emitEffects(r, dt) {
  const fxv = Math.sin(r.rot), fzv = Math.cos(r.rot), rx = -fzv, rz = fxv, rate = Math.min(1, dt * 60);
  const drift = r.driftDir || 0, charge = r.driftCharge ?? (drift ? 1 : 0);
  if (drift !== 0 && charge > 0.25) {
    const c = charge > 1.9 ? C_ORANGE : charge > 0.8 ? C_BLUE : C_YELLOW;
    for (const s of [-1, 1]) if (Math.random() < rate) fx.sparks.spawn(r.x - fxv * 1.3 + rx * s * 1.1, 0.2, r.z - fzv * 1.3 + rz * s * 1.1, -fxv * 4 + rnd(-3, 3) + rx * s * 2, rnd(2, 5), -fzv * 4 + rnd(-3, 3) + rz * s * 2, rnd(0.2, 0.45), c);
  }
  const theme = track.def.theme;
  if ((drift !== 0 || (r.offroad && Math.abs(r.speed) > 8) || r.spin > 0) && Math.random() < rate * 0.5) {
    const dustCol = r.offroad ? { valley: 0xa58b5c, desert: 0xd9b27a, snow: 0xffffff, city: 0x777777, volcano: 0x3a2a26 }[theme] : 0xdddddd;
    fx.smoke.spawn(r.x - fxv * 1.5 + rnd(-0.5, 0.5), 0.4, r.z - fzv * 1.5 + rnd(-0.5, 0.5), dustCol, r.offroad ? 1.6 : 1.2, rnd(0.6, 1.0), r.offroad ? 0.5 : 0.35);
  }
  if (r.boost > 0) for (const s of [-1, 1]) if (Math.random() < rate) fx.sparks.spawn(r.x - fxv * 1.95 + rx * s * 0.35, 0.9, r.z - fzv * 1.95 + rz * s * 0.35, -fxv * 8 + rnd(-1, 1), rnd(0, 1.5), -fzv * 8 + rnd(-1, 1), rnd(0.12, 0.25), _c.copy(C_FLAME).lerp(C_YELLOW, Math.random() * 0.6));
}

// interpolació dels remots (com stepRace() del joc)
function stepRemotes(dt) {
  const k = 1 - Math.exp(-14 * dt);
  for (const r of remotes.values()) {
    const px = r.tx + Math.sin(r.trot) * r.speed * 0.05, pz = r.tz + Math.cos(r.trot) * r.speed * 0.05;
    if (Math.hypot(px - r.x, pz - r.z) > 25) { r.x = px; r.z = pz; r.y = r.ty; }
    r.x += (px - r.x) * k; r.z += (pz - r.z) * k; r.y += (r.ty - r.y) * k; r.rot = lerpAngle(r.rot, r.trot, k);
    r.spinAng = r.spin ? (r.spinAng || 0) + dt * 14 : 0;
    const st = { x: r.x, y: r.y, air: r.air, vy: r.vy, falling: r.falling, glide: r.glide, trick: r.trick, item: r.item, rolling: 0, z: r.z, rot: r.rot, speed: r.speed, steer: r.steer, driftDir: r.drift, driftCharge: r.drift ? 1 : 0, boost: r.boost, spin: r.spin, spinAng: r.spinAng, shield: r.shield, hop: 0, offroad: false };
    animateKart(r.kart, st, dt); emitEffects(st, dt);
  }
  items.update(dt, []);
}

// ============================================================
//  Càmeres
// ============================================================
const cam = { mode: 'auto', shot: null, shotT: 0, corner: 0, followId: null, label: '' };
let corners = [], camYaw = 0;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), desired = new THREE.Vector3(), tmp = new THREE.Vector3();
const ray = new THREE.Raycaster();

function setLabel(t) { if (t !== cam.label) { cam.label = t; ui.setCameraLabel(t); } }
function setFov(f, t) { camera.fov += (f - camera.fov) * clamp(t, 0, 1); camera.updateProjectionMatrix(); }

// ¿Es veu l'àpex des d'aquí sense cap objecte pel mig?
function clearView(from, to) {
  try {
    tmp.subVectors(to, from); const d = tmp.length(); tmp.normalize();
    ray.set(from, tmp); ray.near = 1; ray.far = d - 3; ray.camera = camera;
    return !ray.intersectObjects(world.scene.children, true).some(h => h.object.isMesh);
  } catch { return true; }
}

// Corbes = màxims locals de |curvatura| separats >= 60 mostres; càmera a l'exterior
function findCorners() {
  const N = track.pts.length, c = track.curv, peaks = [];
  for (let i = 0; i < N; i++) { const a = Math.abs(c[i]); if (a > 0.4 && a >= Math.abs(c[(i + 1) % N]) && a >= Math.abs(c[(i - 1 + N) % N])) peaks.push([i, a]); }
  peaks.sort((a, b) => b[1] - a[1]);
  const kept = [];
  for (const [i] of peaks) if (kept.every(j => Math.min(Math.abs(i - j), N - Math.abs(i - j)) >= 60)) kept.push(i);
  kept.sort((a, b) => a - b);
  corners = kept.map(i => {
    const p = track.pts[i], r = track.rights[i], side = c[i] > 0 ? -1 : 1; // exterior = contrari al centre de gir
    const apex = new THREE.Vector3(p.x, 1, p.z);
    const at = (off, h) => new THREE.Vector3(p.x + r.x * side * (track.WALL + off), h, p.z + r.z * side * (track.WALL + off));
    const cands = [at(10, 11), at(12, 14), at(8, 9), at(11, 13)];
    return { i, x: p.x, z: p.z, apex, pos: cands.find(v => clearView(v, apex)) || cands[0] };
  });
}

const karts = () => { const l = race.ranking.map(id => remotes.get(id)).filter(Boolean); return l.length ? l : [...remotes.values()]; };
const nearC = (c, k) => Math.hypot(k.x - c.x, k.z - c.z) < 70;

// pla fix d'una corba: segueix suaument el centre dels karts propers
function cornerShot(c, ks, dt, cut) {
  camera.position.copy(c.pos);
  const near = ks.filter(k => nearC(c, k));
  if (near.length) desired.set(near.reduce((s, k) => s + k.x, 0) / near.length, 1, near.reduce((s, k) => s + k.z, 0) / near.length);
  else desired.copy(c.apex);
  const spread = near.reduce((m, k) => Math.max(m, Math.hypot(k.x - desired.x, k.z - desired.z)), 0);
  if (cut) camLook.copy(desired); else camLook.lerp(desired, 1 - Math.exp(-3 * dt));
  camera.lookAt(camLook);
  const d = camera.position.distanceTo(camLook);
  setFov(clamp(2 * Math.atan((9 + spread) / d) * 180 / Math.PI, 16, 55), cut ? 1 : dt * 3);
}

// persecució: darrere i alta, suau
function chaseShot(r, dt, cut) {
  const fx_ = Math.sin(r.rot), fz_ = Math.cos(r.rot), k = cut ? 1 : 1 - Math.exp(-3 * dt);
  desired.set(r.x - fx_ * 16, (r.y || 0) + 8, r.z - fz_ * 16); camPos.lerp(desired, k);
  camera.position.copy(camPos);
  desired.set(r.x + fx_ * 8, (r.y || 0) + 1, r.z + fz_ * 8); camLook.lerp(desired, k);
  camera.lookAt(camLook);
  setFov(55, cut ? 1 : dt * 3);
}

// realitzador de TV: puntua cada corba (líder i 2n pesen més), pla mínim 3 s, tall sec
function director(ks, dt) {
  cam.shotT += dt;
  const leader = ks[0];
  let want = 'chase';
  if (corners.some(c => nearC(c, leader))) {
    let best = -1;
    corners.forEach((c, i) => {
      let s = i === cam.shot ? 0.5 : 0;
      ks.forEach((k, j) => { if (nearC(c, k)) s += 1 + (j === 0 ? 3 : j === 1 ? 2 : 0); });
      if (s > best) { best = s; want = i; }
    });
  }
  let cut = false;
  if (want !== cam.shot && (cam.shot === null || cam.shotT >= 3)) { cam.shot = want; cam.shotT = 0; cut = true; }
  if (cam.shot === 'chase') { chaseShot(leader, dt, cut); setLabel('CÀMERA: Persecució · Auto'); }
  else { cornerShot(corners[cam.shot], ks, dt, cut); setLabel(`CÀMERA: Corba ${cam.shot + 1} · Auto`); }
}

// 3a persona: la fórmula d'updateCamera() del joc (amb l'antimur)
function followShot(r, dt) {
  r.idx = track.nearest(r.x, r.z, r.idx ?? -1, 30);
  if (!(r.spin > 0)) camYaw = lerpAngle(camYaw, r.rot - (r.drift || 0) * 0.25, 1 - Math.exp(-5 * dt));
  const back = r.speed < -2 ? -1 : 1, D = r.glide ? 9.5 : 7.8;
  desired.set(r.x - Math.sin(camYaw) * D * back, 3.3 + Math.max(r.y || 0, r.falling ? 2 : -99) + (r.glide ? 3.8 : 0) + (r.falling ? 4 : 0), r.z - Math.cos(camYaw) * D * back);
  const ci = track.nearest(desired.x, desired.z, r.idx, 20), lat = track.lateral(desired.x, desired.z, ci);
  if (Math.abs(lat) > track.WALL - 0.4 && !track.noWall(ci, Math.sign(lat))) { const rr = track.rights[ci], over = Math.abs(lat) - (track.WALL - 0.4); desired.x -= rr.x * over * Math.sign(lat); desired.z -= rr.z * over * Math.sign(lat); desired.y += 1; }
  camPos.lerp(desired, 1 - Math.exp(-9 * dt));
  camera.position.copy(camPos);
  camLook.set(r.x + Math.sin(camYaw) * 4 * (r.falling ? 0.2 : 1), 1.3 + (r.y || 0), r.z + Math.cos(camYaw) * 4 * (r.falling ? 0.2 : 1));
  camera.lookAt(camLook);
  setFov(64 + Math.min(Math.abs(r.speed), 64) * 0.28 + (r.boost > 0 ? 9 : 0), dt * 4);
}

// vista alta amb tot el circuit
function aerialShot() {
  const b = track.bounds, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, t = Math.tan(25 * Math.PI / 180);
  const h = Math.max((b.maxZ - b.minZ) / 2 / t, (b.maxX - b.minX) / 2 / (t * camera.aspect)) * 1.2;
  camera.position.set(cx, h, cz + h * 0.25); camera.lookAt(cx, 0, cz);
  if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
}

function menuCamera(now) {
  const b = track.bounds, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, a = now * 0.00005;
  camera.position.set(cx + Math.cos(a) * 330, 150, cz + Math.sin(a) * 330); camera.lookAt(cx, 0, cz);
  if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
}

function follow(id) {
  const r = remotes.get(id); if (!r) return;
  cam.mode = 'follow'; cam.followId = id;
  camYaw = r.rot; camPos.set(r.x - Math.sin(r.rot) * 8, (r.y || 0) + 3.3, r.z - Math.cos(r.rot) * 8);
  setLabel('Seguint: ' + ((race.players.get(id) || {}).name || '?'));
}

function updateCamera(dt) {
  const ks = karts();
  if (!ks.length) return menuCamera(performance.now());
  if (cam.mode === 'follow') {
    const r = remotes.get(cam.followId);
    if (r) return followShot(r, dt);
    cam.mode = 'auto'; cam.shot = null; // el pilot ha marxat
  }
  if (cam.mode === 'aerial') return aerialShot();
  if (cam.mode === 'corner' && corners.length) { cornerShot(corners[cam.corner], ks, dt, false); return; }
  if (!corners.length) { chaseShot(ks[0], dt, cam.shot !== 'chase'); cam.shot = 'chase'; return setLabel('CÀMERA: Persecució · Auto'); }
  director(ks, dt);
}

// Tecles: 1–9, 0 = posició actual a la classificació; ←/→ pilot anterior/següent
addEventListener('keydown', e => {
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const key = e.key.toLowerCase();
  if (/^[0-9]$/.test(key)) { const id = race.ranking[(+key + 9) % 10]; if (id) follow(id); }
  else if (key === 'arrowleft' || key === 'arrowright') {
    const ids = race.ranking.filter(id => remotes.has(id)); if (!ids.length) return;
    const cur = cam.mode === 'follow' ? ids.indexOf(cam.followId) : -1, d = key === 'arrowright' ? 1 : -1;
    follow(ids[cur < 0 ? 0 : (cur + d + ids.length) % ids.length]);
  }
  else if (key === 'a') { cam.mode = 'auto'; cam.shot = null; }
  else if (key === 'c' && corners.length) {
    cam.corner = cam.mode === 'corner' ? (cam.corner + 1) % corners.length : 0; cam.mode = 'corner';
    cornerShot(corners[cam.corner], karts(), 0, true); setLabel(`CÀMERA: Corba ${cam.corner + 1}`);
  }
  else if (key === 'v') { cam.mode = 'aerial'; setLabel('CÀMERA: Aèria'); }
  else if (key === 'f') { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch { } }
});

// ============================================================
//  Xarxa
// ============================================================
function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function connect() {
  ui.setStatus('Connectant…');
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { watching = false; send(code ? { type: 'watch', code } : { type: 'watch' }); };
  ws.onclose = () => { watching = false; ui.setStatus('Connexió perduda. Reconnectant…'); setTimeout(connect, 2000); };
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } onMessage(m); };
}

function startRace(players) {
  clearKarts();
  race.players = new Map(players.map(p => [p.id, p]));
  for (const p of players) addRemote(p);
  race.ranking = players.map(p => p.id);
  ui.showRace(code, track);
  cam.shot = null; if (cam.mode === 'follow' && !remotes.has(cam.followId)) cam.mode = 'auto';
}

function onMessage(m) {
  switch (m.type) {
    case 'watching': code = m.code; watching = true; ui.setStatus(null); break;
    case 'error':
      if (!watching && code) { code = null; send({ type: 'watch' }); } // la sala ja no existeix: en creem una
      else ui.notify(m.msg || 'Error');
      break;
    case 'lobby':
      race.players = new Map(m.players.map(p => [p.id, p]));
      if (m.state === 'lobby') {
        loadTrack(m.track); clearKarts(); race.state = 'lobby'; race.ranking = [];
        ui.showLobby(m); ui.setCountdown(null);
      } else if (race.state === 'lobby') { // ens connectem amb la cursa ja començada
        loadTrack(m.track); startRace(m.players); race.state = 'racing';
      }
      break;
    case 'countdown':
      loadTrack(m.track); startRace(m.players);
      race.state = 'countdown'; race.goAt = performance.now() + m.ms; race.lastCount = 99;
      break;
    case 'go':
      race.state = 'racing'; race.startTime = performance.now();
      ui.setCountdown('YA!'); setTimeout(() => { if (race.state === 'racing') ui.setCountdown(null); }, 1000);
      break;
    case 'snap': {
      if (!world) break;
      for (const s of m.players) {
        let r = remotes.get(s.id);
        if (!r) { const p = race.players.get(s.id); if (!p) continue; r = addRemote(p); }
        Object.assign(r, { tx: s.x, tz: s.z, ty: s.y || 0, trot: s.rot, speed: s.speed, steer: s.steer, drift: s.drift, boost: s.boost, spin: s.spin, shield: s.shield, air: s.air, glide: s.glide, trick: s.trick, falling: s.falling, vy: s.vy || 0, item: s.held || null, passed: s.passed | 0, finished: !!s.finished });
      }
      for (const [id, r] of remotes) if (!m.ranking.includes(id)) { world.scene.remove(r.kart.group); remotes.delete(id); }
      race.ranking = m.ranking;
      break;
    }
    case 'fx':
      if (!world) break;
      if (m.ev === 'box') { const b = world.itemBoxes[m.i]; if (b && b.mesh.visible) world.breakBox(b); }
      else if (m.ev === 'hit') items.remove(m.id, true);
      else if (['missile', 'ball', 'oil'].includes(m.ev)) items.spawn(m);
      break;
    case 'finish': ui.notify(`🏁 ${m.name} acaba: ${fmtTime(m.time)}`); break;
    case 'left': if (m.name) ui.notify(`${m.name} ha sortit`); break;
    case 'results': race.state = 'results'; ui.setCountdown(null); ui.showResults(m.ranking, code); break;
  }
}

// ============================================================
//  HUD (cada ~150 ms)
// ============================================================
let hudT = 0;
function updateHud(now) {
  if (race.state === 'countdown') {
    const n = Math.ceil((race.goAt - now) / 1000);
    if (n !== race.lastCount) { race.lastCount = n; ui.setCountdown(n <= 3 && n > 0 ? String(n) : null); }
  }
  if (now - hudT < 150) return; hudT = now;
  ui.updateHud(race.ranking.filter(id => remotes.has(id)).map(id => {
    const r = remotes.get(id), p = race.players.get(id) || {};
    return { id, name: p.name || '?', color: p.color || '#999', lap: Math.min(3, Math.floor(r.passed / 20) + 1), held: r.item || '', finished: r.finished };
  }));
  ui.drawMinimap([...remotes.entries()].map(([id, r]) => ({ x: r.x, z: r.z, color: (race.players.get(id) || {}).color || '#999' })));
}

// ============================================================
//  Bucle principal
// ============================================================
let last = performance.now(), frameN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const inRace = race.state === 'countdown' || race.state === 'racing';
  if (inRace) { stepRemotes(dt); updateCamera(dt); updateHud(now); monitorQuality(dt); }
  else { if (race.state === 'results') stepRemotes(dt); menuCamera(now); }
  const focus = inRace ? { x: camLook.x, z: camLook.z } : { x: camera.position.x * 0.3, z: camera.position.z * 0.3 };
  world.update(dt, now, focus, { state: race.state, countdownLeft: race.goAt - now, sinceGo: now - race.startTime });
  fx.sparks.update(dt); fx.smoke.update(dt); fx.blasts.update(dt);
  frameN++; if (frameN % QUALITY[quality.level].shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
  // nivell de detall: els karts llunyans no dibuixen cara ni bufanda
  for (const r of remotes.values()) {
    const k = r.kart, near = camera.position.distanceTo(k.group.position) < 60;
    if (k.driver.head.visible !== near) { k.driver.head.visible = near; k.driver.scarf[0].visible = near; }
  }
  if (useBloom) composer.render(); else renderer.render(world.scene, camera);
}

loadTrack(0);
connect();
requestAnimationFrame(frame);

// per a les proves
window.__screen = { get mode() { return cam.mode; }, get corners() { return corners.length; }, get code() { return code; }, get karts() { return remotes.size; } };
