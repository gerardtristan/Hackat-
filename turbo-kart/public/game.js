// ============================================================
//  TURBO KART ONLINE — Cliente (frontend)
//  Three.js para el 3D + WebSocket para hablar con el servidor
// ============================================================
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { TRACKS, buildTrack, LAPS, CHECKPOINTS, SAMPLES } from './js/tracks.js';
import { buildWorld, THEMES } from './js/world.js';
import { makeKart, makeTag, animateKart, Racer, MODELS, CHARACTERS } from './js/kart.js';
import { Sparks, Smoke, Blasts, rnd } from './js/fx.js';
import { ItemSystem, ITEMS, rollItem } from './js/items.js';
import { BotBrain } from './js/ai.js';
import { AudioSys } from './js/audio.js';
import { Input } from './js/input.js';

const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#f06292', '#6d4c41', '#eceff1'];
const BOTS = [['Rayo', '#1e88e5', 0.97], ['Turbo', '#43a047', 0.93], ['Nitro', '#fdd835', 0.9], ['Chispa', '#8e24aa', 0.88], ['Trueno', '#00acc1', 0.95], ['Bólido', '#fb8c00', 0.91], ['Ciclón', '#f06292', 0.89], ['Pistón', '#6d4c41', 0.86], ['Neutrón', '#eceff1', 0.94]].map(([n, c, k]) => ['Bot ' + n, c, k]);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const $ = id => document.getElementById(id);
const vib = p => { try { navigator.vibrate && navigator.vibrate(p); } catch { } };
const lerpAngle = (a, b, t) => a + ((((b - a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * t;

// ============================================================
//  Renderizado (con bloom para neones, lava y turbos)
// ============================================================
const canvas = $('game');
{
  let ok = false; try { ok = !!document.createElement('canvas').getContext('webgl2'); } catch { }
  if (!ok) { window.__showFatal && window.__showFatal('Este navegador o visor no tiene WebGL 2 activado, que es lo que usa el 3D. Abre el archivo con Chrome, Edge, Firefox o Safari actualizados (no en la vista previa de una app).'); throw new Error('WebGL2 no disponible'); }
}
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.info.autoReset = false;
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.5, 6000);
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(new THREE.Scene(), camera);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.55, 0.85);
composer.addPass(renderPass); composer.addPass(bloom); composer.addPass(new OutputPass());
let useBloom = !isTouch;
// ---------- Calidad adaptativa: si bajan los FPS, se reduce resolución, bloom y sombras ----------
const QUALITY = [
  { pr: Math.min(devicePixelRatio, 2), bloom: true, shadow: 2048, shadowEvery: 1 },
  { pr: Math.min(devicePixelRatio, 1.5), bloom: true, shadow: 2048, shadowEvery: 1 },
  { pr: Math.min(devicePixelRatio, 1.25), bloom: false, shadow: 1024, shadowEvery: 2 },
  { pr: 1, bloom: false, shadow: 1024, shadowEvery: 2 },
  { pr: 0.8, bloom: false, shadow: 512, shadowEvery: 3 }
];
const quality = { level: isTouch ? 2 : 1, acc: 0, frames: 0, good: 0 };
function applyQuality() {
  const q = QUALITY[quality.level];
  renderer.setPixelRatio(q.pr); composer.setPixelRatio(q.pr); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  useBloom = q.bloom && !isTouch;
  if (world) { const L = world.sunLight; if (L.shadow.mapSize.x !== q.shadow) { L.shadow.mapSize.set(q.shadow, q.shadow); if (L.shadow.map) { L.shadow.map.dispose(); L.shadow.map = null; } } }
}
function monitorQuality(dt) {
  quality.acc += dt; quality.frames++;
  if (quality.acc < 2) return;
  const fps = quality.frames / quality.acc; quality.acc = 0; quality.frames = 0;
  if (fps < 48 && quality.level < QUALITY.length - 1) { quality.level++; quality.good = 0; applyQuality(); }
  else if (fps > 59) { if (++quality.good >= 4 && quality.level > 0) { quality.level--; quality.good = -6; applyQuality(); } }
}

// ============================================================
//  Estado global
// ============================================================
let track = null, world = null, fx = null, items = null, trackIndex = 0;
let myId = null, myColor = COLORS[0], myName = '', myModel = 0, myChar = 0;
let offline = false, ws = null;
const race = { lapTimes: [], state: 'menu', code: null, hostId: null, players: new Map(), ranking: [], goAt: 0, startTime: 0, finishTime: null, lastCount: 0, msgUntil: 0, botCount: 3 };
let me = null, myKart = null;
const bots = new Map();     // id -> { racer, brain, kart }
const remotes = new Map();  // id -> { kart, x, z, rot, tx, tz, trot, speed, steer, drift, boost, spin, spinAng, shield }
let shake = 0;

function loadTrack(i) {
  if (world && trackIndex === i && track) return;
  if (items) items.clear();
  if (world) world.dispose();
  trackIndex = i;
  track = buildTrack(i);
  world = buildWorld(track, renderer, { lowEnd: isTouch });
  fx = { sparks: new Sparks(world.scene, 1100), smoke: new Smoke(world.scene, isTouch ? 36 : 60), blasts: new Blasts(world.scene) };
  items = new ItemSystem(world.scene, track, fx, { send: e => sendFx(e), getRacer, sfx, onHit: onItemHit });
  renderPass.scene = world.scene;
  bloom.strength = world.theme.bloom; bloom.threshold = world.theme.night ? 0.55 : 0.9;
  if (typeof applyQuality === 'function' && quality) applyQuality();
  buildMinimap();
  myKart = null; bots.clear(); remotes.clear();
}

function getRacer(id) {
  if (me && id === me.id) return me;
  const b = bots.get(id); if (b) return b.racer;
  const r = remotes.get(id); if (r) return r;
  return null;
}
const ownedRacers = () => [me, ...[...bots.values()].map(b => b.racer)].filter(Boolean);
const allBodies = () => [...ownedRacers(), ...remotes.values()];

// ============================================================
//  Entrada (teclado, joystick táctil, mando) y sonido
// ============================================================
const audio = new AudioSys();
const input = new Input({ onItem: () => useItem(), onReset: () => respawn(), onAnyInput: () => audio.init() });
addEventListener('pointerdown', () => audio.init());
let lastInp = { throttle: 0, brake: 0, steer: 0, drift: false };
const tone = (...a) => audio.tone(...a), noiseHit = (...a) => audio.noiseHit(...a);
function sfx(name, pos) {
  let vol = 1;
  if (pos && me && pos !== me) { const d = Math.hypot(pos.x - me.x, pos.z - me.z); vol = Math.max(0, 1 - d / 120); if (vol <= 0.02) return; }
  ({
    launch: () => { noiseHit(0.35, 0.18 * vol, 1800); tone(300, 0.3, 0.05 * vol, 'sawtooth', 2); },
    explode: () => { noiseHit(0.8, 0.4 * vol, 450); tone(90, 0.6, 0.15 * vol, 'sine', 0.4); },
    hit: () => { tone(700, 0.6, 0.1 * vol, 'sawtooth', 0.2); noiseHit(0.4, 0.2 * vol, 1200); },
    shieldBreak: () => tone(1200, 0.35, 0.08 * vol, 'triangle', 0.4),
    turbo: () => { tone(180, 0.7, 0.09 * vol, 'sawtooth', 4); noiseHit(0.6, 0.12 * vol, 3000); },
    shield: () => { tone(880, 0.15, 0.06 * vol, 'triangle'); setTimeout(() => tone(1320, 0.25, 0.06 * vol, 'triangle'), 90); },
    wallHard: () => { noiseHit(0.25, 0.35 * vol, 350); tone(70, 0.2, 0.15 * vol, 'sine', 0.6); }, wallSoft: () => noiseHit(0.15, 0.1 * vol, 1500), bump: () => noiseHit(0.15, 0.22 * vol, 600),
    box: () => [660, 880, 1100, 1320].forEach((f, i) => setTimeout(() => tone(f, 0.08, 0.05 * vol), i * 45)),
    miniturbo: () => tone(520, 0.25, 0.06 * vol, 'square', 2), item: () => { tone(990, 0.1, 0.07 * vol); setTimeout(() => tone(1480, 0.18, 0.07 * vol), 80); },
    boostpad: () => tone(300, 0.4, 0.07 * vol, 'sawtooth', 3), warn: () => tone(1500, 0.07, 0.05, 'square'),
    jump: () => tone(260, 0.25, 0.06 * vol, 'triangle', 1.8), glide: () => { noiseHit(0.8, 0.12, 2500); tone(330, 0.5, 0.06, 'triangle', 1.5); },
    trick: () => [880, 1175, 1568].forEach((f, i) => setTimeout(() => tone(f, 0.08, 0.06), i * 40)), land: () => noiseHit(0.2, 0.18, 500),
    ring: () => { tone(1046, 0.12, 0.07); setTimeout(() => tone(1568, 0.2, 0.07), 70); },
    fall: () => tone(600, 1.2, 0.08, 'triangle', 0.15), rescue: () => [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.12, 0.06, 'triangle'), i * 70)), tick: () => tone(1800, 0.025, 0.025, 'square')
  }[name] || (() => { }))();
}

// ============================================================
//  Karts: crear, simular y efectos
// ============================================================
function spawnRacers(players) {
  for (const b of bots.values()) world.scene.remove(b.kart.group);
  for (const r of remotes.values()) world.scene.remove(r.kart.group);
  if (myKart) world.scene.remove(myKart.group);
  bots.clear(); remotes.clear(); items.clear();
  for (const p of players) {
    if (p.id === myId) {
      me = new Racer(myId, track, p.model | 0, p.char | 0); me.reset(p.slot);
      myKart = makeKart(myColor, { model: p.model | 0, char: p.char | 0, lights: !!world.theme.night }); world.scene.add(myKart.group);
      animateKart(myKart, me, 0.016);
    } else if (p.bot) {
      const racer = new Racer(p.id, track, p.model | 0, p.char | 0); racer.reset(p.slot);
      const kart = makeKart(p.color, { model: p.model | 0, char: p.char | 0 }); kart.group.add(makeTag(p.name, p.color)); world.scene.add(kart.group);
      bots.set(p.id, { racer, brain: new BotBrain(racer, p.skill), kart, name: p.name, color: p.color });
      animateKart(kart, racer, 0.016);
    } else {
      const g = track.gridPos(p.slot);
      const kart = makeKart(p.color, { model: p.model | 0, char: p.char | 0 }); kart.group.add(makeTag(p.name, p.color)); world.scene.add(kart.group);
      const r = { id: p.id, kart, y: 0, ty: 0, air: 0, glide: 0, trick: 0, item: null, x: g.x, z: g.z, rot: g.rot, tx: g.x, tz: g.z, trot: g.rot, speed: 0, steer: 0, drift: 0, boost: 0, spin: 0, spinAng: 0, shield: 0 };
      remotes.set(p.id, r); animateKart(kart, { ...r, driftDir: 0 }, 0.016);
    }
  }
}

function respawn() {
  if (!me || race.state !== 'racing' || me.finished) return;
  const now = performance.now(); if (now - (me.lastRespawn || 0) < 1500) return; me.lastRespawn = now;
  const p = track.point(me.idx);
  Object.assign(me, { x: p.x, z: p.z, rot: p.rot, speed: 0, driftDir: 0, driftCharge: 0 });
  showMsg('↺', 600);
}

function useItem() {
  if (!me || race.state !== 'racing' || me.finished || !me.item || me.rolling > 0 || me.spin > 0) return;
  const evt = items.use(me, race.ranking);
  if (evt) sendFx(evt);
}

const _c = new THREE.Color(), C_BLUE = new THREE.Color(0x4fc3ff), C_ORANGE = new THREE.Color(0xff8a1f), C_YELLOW = new THREE.Color(0xfff3a0), C_FLAME = new THREE.Color(0xff5a1f), C_WHITE = new THREE.Color(0xffffff);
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

function handleEvents(r, isMe) {
  for (const e of r.events) {
    if (e === 'wallHard' || e === 'wallSoft' || e === 'bump') {
      const fxv = Math.sin(r.rot), fzv = Math.cos(r.rot);
      fx.sparks.burst(r.x + fxv * 1.5, 0.6, r.z + fzv * 1.5, e === 'wallHard' ? 25 : 8, 9, 0.35, C_YELLOW);
      if (isMe) { sfx(e); if (e !== 'wallSoft') shake = Math.max(shake, e === 'wallHard' ? 0.5 : 0.25); }
    }
    if (e === 'land' || e === 'landGlide') { for (let k = 0; k < 6; k++) fx.smoke.spawn(r.x + rnd(-1.5, 1.5), 0.3, r.z + rnd(-1.5, 1.5), 0xcccccc, 1.4, 0.7, 0.35); if (isMe) { sfx('land'); shake = Math.max(shake, 0.2); } }
    if (e === 'trickboost') fx.sparks.burst(r.x, (r.y || 0) + 1, r.z, 30, 8, 0.4, C_YELLOW);
    if (isMe && e === 'jump') sfx('jump');
    if (isMe && e === 'fall') { sfx('fall'); showMsg('¡AL VACÍO!', 1400); }
    if (e === 'rescued') { fx.sparks.burst(r.x, 7, r.z, 30, 6, 0.6, C_BLUE); if (isMe) { sfx('rescue'); shake = 0; } }
    if (isMe && e === 'glide') { sfx('glide'); pickupPop('🪂 ¡ALA DELTA! Gira para planear'); }
    if (isMe && e === 'trick') { sfx('trick'); pickupPop('✨ ¡TRUCO!'); }
    if (isMe && e === 'trickboost') sfx('miniturbo');
    if (e === 'spin' && isMe) { shake = 0.8; vib([40, 30, 60]); }
    if (!isMe) continue;
    if (e === 'miniturbo') sfx('miniturbo');
    if (e === 'lap' || e === 'lastlap' || e === 'finish') { const t = performance.now() - race.startTime; race.lapTimes.push(t - race.lapTimes.reduce((a, b) => a + b, 0)); }
    if (e === 'lap') showMsg(`VUELTA ${r.lapsDone + 1}`, 1500);
    if (e === 'lastlap') { showMsg('¡ÚLTIMA VUELTA!', 1800); tone(784, 0.3, 0.08); }
    if (e === 'finish') { race.finishTime = performance.now() - race.startTime; r.finishTime = race.finishTime; showMsg('¡META!', 2500); tone(1046, 0.6, 0.1); }
  }
  r.events.length = 0;
}

// Cajas de objetos y placas de turbo para los karts simulados aquí
function pickups(r, rank, total, isMe, dt) {
  if (r.air) for (const ring of world.rings) {
    if (Math.hypot(r.x - ring.x, r.z - ring.z) < 3.8 && Math.abs((r.y + 1) - ring.y) < 3.6 && !(r.ringCd[ring.x] > performance.now())) {
      r.ringCd[ring.x] = performance.now() + 4000; r.boost = Math.max(r.boost, 0.9); r.speed = Math.max(r.speed, 50);
      fx.sparks.burst(ring.x, ring.y, ring.z, 40, 12, 0.5, C_BLUE);
      if (isMe) { sfx('ring'); pickupPop('💫 ¡AROS TURBO!'); }
    }
  }
  for (const b of world.boostPads) if (Math.hypot(r.x - b.x, r.z - b.z) < 3.6 && race.state === 'racing') { if (r.boost < 0.9 && isMe) sfx('boostpad'); r.boost = Math.max(r.boost, 1.1); }
  if (r.rolling > 0) { r.rolling -= dt; if (r.rolling <= 0) { r.item = rollItem(rank, total); if (isMe) { sfx('item'); pickupPop(`${ITEMS[r.item].icon} ¡${ITEMS[r.item].name.toUpperCase()}!`); const bx = $('item-box'); bx.classList.remove('got'); void bx.offsetWidth; bx.classList.add('got'); vib(20); } } }
  world.itemBoxes.forEach((b, i) => {
    if (!b.mesh.visible || b.respawn > 0) return;
    if (Math.hypot(r.x - b.x, r.z - b.z) < 2.7 && (r.y || 0) < 3.5) {
      world.breakBox(b);
      fx.sparks.burst(b.x, 1.5, b.z, 30, 9, 0.5, C_WHITE.clone().setHSL(Math.random(), 1, 0.6));
      if (!r.item && !(r.rolling > 0)) { r.rolling = 1.2; if (isMe) sfx('box'); }
      if (!offline) sendFx({ ev: 'box', i });
    }
  });
}

// ============================================================
//  Bucle de simulación de la carrera
// ============================================================
function computeLocalRanking() {
  const list = ownedRacers().map(r => ({ id: r.id, finished: r.finished, t: r.finishTime ?? Infinity, p: r.passed + r.frac }));
  list.sort((a, b) => (a.finished && b.finished) ? a.t - b.t : a.finished ? -1 : b.finished ? 1 : b.p - a.p);
  race.ranking = list.map(x => x.id);
}

function stepRace(dt, now) {
  const racing = race.state === 'racing';
  const bodies = allBodies();
  if (offline) computeLocalRanking();
  const total = race.ranking.length || 1;
  const rankOf = id => Math.max(1, race.ranking.indexOf(id) + 1);

  // Jugador
  if (me) {
    lastInp = input.read(dt);
    me.step(dt, lastInp, racing && !me.finished, bodies);
    pickups(me, rankOf(me.id), total, true, dt);
    handleEvents(me, true);
    animateKart(myKart, me, dt); emitEffects(me, dt);
  }
  // Bots (solo en práctica)
  for (const [id, b] of bots) {
    const r = b.racer;
    const pos = race.ranking.indexOf(id);
    const aheadId = pos > 0 ? race.ranking[pos - 1] : null, behindId = race.ranking[pos + 1];
    const ah = aheadId && getRacer(aheadId), bh = behindId && getRacer(behindId);
    let threat = false; for (const o of items.objs.values()) if (o.owner !== id && o.ev !== 'oil' && Math.hypot(o.mesh.position.x - r.x, o.mesh.position.z - r.z) < 25) threat = true;
    const ctx = {
      racing, threat,
      gap: me ? ((me.passed + me.frac) - (r.passed + r.frac)) * (track.len / CHECKPOINTS) : 0,
      ahead: ah ? { x: ah.x, z: ah.z, dist: Math.hypot(ah.x - r.x, ah.z - r.z) } : null,
      behind: bh ? { dist: Math.hypot(bh.x - r.x, bh.z - r.z) } : null
    };
    const inp = b.brain.input(dt, track, ctx);
    r.step(dt, inp, racing && !r.finished, bodies);
    if (inp.useItem && racing && !r.finished && r.item && !(r.rolling > 0) && r.spin <= 0) items.use(r, race.ranking);
    pickups(r, rankOf(id), total, false, dt);
    for (const e of r.events) if (e === 'finish') r.finishTime = performance.now() - race.startTime;
    handleEvents(r, false);
    animateKart(b.kart, r, dt); emitEffects(r, dt);
  }
  // Jugadores remotos: interpolación suave
  const k = 1 - Math.exp(-14 * dt);
  for (const r of remotes.values()) {
    const px = r.tx + Math.sin(r.trot) * r.speed * 0.05, pz = r.tz + Math.cos(r.trot) * r.speed * 0.05;
    if (Math.hypot(px - r.x, pz - r.z) > 25) { r.x = px; r.z = pz; r.y = r.ty; }
    r.x += (px - r.x) * k; r.z += (pz - r.z) * k; r.y += (r.ty - r.y) * k; r.rot = lerpAngle(r.rot, r.trot, k);
    r.spinAng = r.spin ? (r.spinAng || 0) + dt * 14 : 0;
    const st = { x: r.x, y: r.y, air: r.air, vy: r.vy, falling: r.falling, glide: r.glide, trick: r.trick, item: r.item, rolling: 0, z: r.z, rot: r.rot, speed: r.speed, steer: r.steer, driftDir: r.drift, driftCharge: r.drift ? 1 : 0, boost: r.boost, spin: r.spin, spinAng: r.spinAng, shield: r.shield, hop: 0, offroad: false };
    animateKart(r.kart, st, dt); emitEffects(st, dt);
  }
  items.update(dt, ownedRacers());

  // Fin de la carrera en modo práctica
  if (offline && racing && me && me.finished) {
    const allDone = [...bots.values()].every(b => b.racer.finished);
    if (allDone || now - race.startTime - me.finishTime > 20000) finishPractice();
  }
}

// ============================================================
//  Cámara
// ============================================================
let camYaw = 0;
const camPos = new THREE.Vector3(0, 60, 0), camLook = new THREE.Vector3();
function updateCamera(dt) {
  const spin = me.spin > 0;
  if (!spin) camYaw = lerpAngle(camYaw, me.rot - me.driftDir * 0.25, 1 - Math.exp(-5 * dt));
  const back = me.speed < -2 ? -1 : 1;
  const desired = new THREE.Vector3(me.x - Math.sin(camYaw) * (me.glide ? 9.5 : 7.8) * back, 3.3 + Math.max(me.y, me.falling ? 2 : -99) + (me.glide ? 3.8 : 0) + (me.falling ? 4 : 0), me.z - Math.cos(camYaw) * (me.glide ? 9.5 : 7.8) * back);
  // evita que la cámara atraviese los muros
  const ci = track.nearest(desired.x, desired.z, me.idx, 20), lat = track.lateral(desired.x, desired.z, ci);
  if (Math.abs(lat) > track.WALL - 0.4 && !track.noWall(ci, Math.sign(lat))) { const r = track.rights[ci], over = Math.abs(lat) - (track.WALL - 0.4); desired.x -= r.x * over * Math.sign(lat); desired.z -= r.z * over * Math.sign(lat); desired.y += 1; }
  camPos.lerp(desired, 1 - Math.exp(-9 * dt));
  camera.position.copy(camPos);
  if (shake > 0) { shake = Math.max(0, shake - dt * 1.8); camera.position.x += rnd(-1, 1) * shake * 0.4; camera.position.y += rnd(-1, 1) * shake * 0.3; }
  camLook.set(me.x + Math.sin(camYaw) * 4 * (me.falling ? 0.2 : 1), 1.3 + me.y, me.z + Math.cos(camYaw) * 4 * (me.falling ? 0.2 : 1));
  camera.lookAt(camLook);
  const fov = 64 + Math.min(Math.abs(me.speed), 64) * 0.28 + (me.boost > 0 ? 9 : 0);
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix();
}
function menuCamera(now) {
  const b = track.bounds, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, a = now * 0.00005;
  camera.position.set(cx + Math.cos(a) * 330, 150, cz + Math.sin(a) * 330); camera.lookAt(cx, 0, cz);
  if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
}

// ============================================================
//  HUD
// ============================================================
const mini = $('minimap'), mctx = mini.getContext('2d');
let mm = null, trackPath = null;
function buildMinimap() {
  const b = track.bounds, sc = 150 / Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
  mm = (x, z) => [10 + (b.maxX - x) * sc, 10 + (z - b.minZ) * sc];
  trackPath = new Path2D();
  track.pts.forEach((p, i) => { const [a, c] = mm(p.x, p.z); i ? trackPath.lineTo(a, c) : trackPath.moveTo(a, c); });
  trackPath.closePath();
}
function drawMinimap() {
  mctx.clearRect(0, 0, 170, 170); mctx.lineJoin = 'round';
  mctx.strokeStyle = 'rgba(0,0,0,.45)'; mctx.lineWidth = 9; mctx.stroke(trackPath);
  mctx.strokeStyle = 'rgba(255,255,255,.85)'; mctx.lineWidth = 4; mctx.stroke(trackPath);
  const dot = (x, z, color, r) => { const [a, b] = mm(x, z); mctx.fillStyle = color; mctx.beginPath(); mctx.arc(a, b, r, 0, Math.PI * 2); mctx.fill(); mctx.strokeStyle = '#000'; mctx.lineWidth = 1.5; mctx.stroke(); };
  for (const o of items.objs.values()) if (o.ev === 'missile') dot(o.mesh.position.x, o.mesh.position.z, '#ff3030', 2.5);
  for (const [id, r] of remotes) dot(r.x, r.z, (race.players.get(id) || {}).color || '#999', 4.5);
  for (const b of bots.values()) dot(b.racer.x, b.racer.z, b.color, 4.5);
  if (me) dot(me.x, me.z, myColor, 6.5);
}
const fmtTime = ms => { if (ms == null) return '—'; const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, x = Math.floor(ms % 1000); return `${m}:${String(s).padStart(2, '0')}.${String(x).padStart(3, '0')}`; };
const hudMsg = $('hud-msg');
function showMsg(text, ms = 1200) { hudMsg.textContent = text; hudMsg.classList.add('show'); race.msgUntil = performance.now() + ms; }
function toast(text) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = text; $('toasts').appendChild(d); setTimeout(() => d.remove(), 3500); }
const itemKeys = Object.keys(ITEMS);
const ITEM_HELP = { turbo: 'Acelerón instantáneo', missile: 'Persigue al de delante', ball: 'Recta, rebota en muros', oil: 'Se suelta detrás', shield: 'Bloquea un impacto' };
function nameOf(id) {
  if (me && id === me.id) return 'Tú';
  const b = bots.get(id); if (b) return b.name;
  const p = race.players.get(id); return p ? p.name : '?';
}
function colorOf(id) {
  if (me && id === me.id) return myColor;
  const b = bots.get(id); if (b) return b.color;
  const p = race.players.get(id); return p ? p.color : '#999';
}
function addFeed(text, cls = '') {
  const el = $('feed'), d = document.createElement('div'); d.textContent = text; d.className = cls; el.appendChild(d);
  while (el.children.length > 4) el.firstChild.remove();
  setTimeout(() => { d.style.opacity = 0; setTimeout(() => d.remove(), 500); }, 4000);
}
function flash(color = 'red') {
  const v = $('vignette'); v.className = color === 'blue' ? 'blue' : ''; v.style.opacity = 1; setTimeout(() => v.style.opacity = 0, 250);
}
function onItemHit(owner, victim, kind, spun) {
  const icon = ITEMS[kind] ? ITEMS[kind].icon : '💥';
  const cls = me && victim === me.id ? 'me' : (me && owner === me.id ? 'mine' : '');
  addFeed(`${nameOf(owner)} ${icon} → ${nameOf(victim)}${spun === false ? ' (escudo)' : ''}`, cls);
  if (me && victim === me.id) flash(spun === false ? 'blue' : 'red');
}
let popT = 0;
function pickupPop(text) { const p = $('pickup-pop'); p.textContent = text; p.classList.add('show'); clearTimeout(popT); popT = setTimeout(() => p.classList.remove('show'), 1300); }

// Velocímetro analógico
const gauge = $('gauge'), gctx = gauge.getContext('2d');
function drawGauge() {
  const w = 220, h = 130, cx = w / 2, cy = 112, R = 86;
  gctx.clearRect(0, 0, w, h);
  const kmh = Math.abs(me.speed) * 3.4, max = 220, a0 = Math.PI * 0.85, a1 = Math.PI * 2.15;
  const a = a0 + (a1 - a0) * Math.min(1, kmh / max);
  gctx.lineCap = 'round';
  gctx.lineWidth = 12; gctx.strokeStyle = 'rgba(10,12,18,.55)'; gctx.beginPath(); gctx.arc(cx, cy, R, a0, a1); gctx.stroke();
  const grd = gctx.createLinearGradient(cx - R, 0, cx + R, 0); grd.addColorStop(0, '#4fc3ff'); grd.addColorStop(0.6, '#ffd54f'); grd.addColorStop(1, '#ff3d3d');
  gctx.strokeStyle = me.boost > 0 ? '#ff7a1f' : grd; gctx.beginPath(); gctx.arc(cx, cy, R, a0, a); gctx.stroke();
  // carga del derrape (anillo interior)
  if (me.driftDir) {
    const c = Math.min(1, me.driftCharge / 1.9);
    gctx.lineWidth = 6; gctx.strokeStyle = me.driftCharge > 1.9 ? '#ff8a1f' : me.driftCharge > 0.8 ? '#4fc3ff' : '#fff3a0';
    gctx.beginPath(); gctx.arc(cx, cy, R - 14, a0, a0 + (a1 - a0) * c); gctx.stroke();
  }
  gctx.fillStyle = '#fff'; gctx.textAlign = 'center'; gctx.shadowColor = 'rgba(0,0,0,.6)'; gctx.shadowBlur = 6;
  gctx.font = 'italic 900 44px system-ui, sans-serif'; gctx.fillText(Math.round(kmh), cx, cy - 18);
  gctx.font = '700 13px system-ui, sans-serif'; gctx.fillText(me.boost > 0 ? 'TURBO!' : 'km/h', cx, cy + 2);
  gctx.shadowBlur = 0;
}

let lbT = 0, warnT = 0, rollTick = 0, rollIdx = 0;
function updateHud(now, dt) {
  if (race.state === 'countdown') {
    const n = Math.ceil((race.goAt - now) / 1000);
    if (n !== race.lastCount) { race.lastCount = n; if (n <= 3 && n > 0) { showMsg(String(n), 900); tone(440, 0.2, 0.1); } else if (n > 3) showMsg(track.def.name.toUpperCase(), 1000); }
  }
  if (race.msgUntil && now > race.msgUntil) { hudMsg.classList.remove('show'); race.msgUntil = 0; }
  const pos = Math.max(1, race.ranking.indexOf(myId) + 1);
  $('hud-pos').textContent = pos + 'º'; $('hud-pos').className = pos === 1 ? 'p1' : '';
  $('hud-poscount').textContent = '/ ' + Math.max(race.ranking.length, 1);
  $('hud-lap').textContent = me.finished ? '🏁 META' : `VUELTA ${Math.min(LAPS, me.lapsDone + 1)}/${LAPS}`;
  $('hud-time').textContent = fmtTime(race.state === 'racing' ? (me.finished ? race.finishTime : now - race.startTime) : (race.finishTime || 0));
  $('wrongway').classList.toggle('hidden', !me.wrong);
  $('shield-ind').classList.toggle('hidden', !(me.shield > 0));

  // Clasificación en directo (hasta 10)
  if (now - lbT > 200) {
    lbT = now;
    const ol = $('leaderboard'); ol.innerHTML = '';
    race.ranking.forEach((id, i) => {
      const li = document.createElement('li'); if (id === myId) li.className = 'me';
      const r = getRacer(id);
      li.innerHTML = `<span class="n">${i + 1}</span><span class="d"></span><span class="nm"></span><span class="fl"></span>`;
      li.querySelector('.d').style.background = colorOf(id);
      li.querySelector('.nm').textContent = nameOf(id);
      li.querySelector('.fl').textContent = r && r.finished ? '🏁' : (r && r.spin > 0 ? '💫' : '');
      ol.appendChild(li);
    });
    $('hud-laps').innerHTML = race.lapTimes.map((t, i) => `V${i + 1} ${fmtTime(t)}`).join('<br>');
  }

  // Objeto
  const box = $('item-box'), slot = $('item-slot'), nm = $('item-name');
  if (me.rolling > 0) {
    rollTick -= dt * 1000;
    if (rollTick <= 0) { rollIdx = (rollIdx + 1) % itemKeys.length; rollTick = 55 + (1.2 - me.rolling) * 230; sfx('tick'); slot.style.transform = 'translateY(-6px)'; setTimeout(() => slot.style.transform = '', 40); }
    slot.textContent = ITEMS[itemKeys[rollIdx]].icon; box.classList.add('rolling'); box.classList.remove('ready'); nm.textContent = '…';
  }
  else if (me.item) {
    slot.textContent = ITEMS[me.item].icon; box.classList.remove('rolling'); box.classList.add('ready');
    nm.innerHTML = `${ITEMS[me.item].name}<small>${isTouch ? 'Pulsa el botón amarillo' : 'Pulsa E para usar'} · ${ITEM_HELP[me.item]}</small>`;
  } else { slot.textContent = ''; box.classList.remove('rolling', 'ready'); nm.textContent = ''; }
  $('btn-item-icon').textContent = me.rolling > 0 ? '…' : (me.item ? ITEMS[me.item].icon : '·');

  // Aviso de misil que viene a por mí
  let warn = false;
  for (const o of items.objs.values()) if (o.ev === 'missile' && o.target === myId && Math.hypot(o.mesh.position.x - me.x, o.mesh.position.z - me.z) < 90) warn = true;
  $('missile-warn').classList.toggle('hidden', !warn);
  if (warn) { warnT -= dt; if (warnT <= 0) { sfx('warn'); warnT = 0.3; } }

  $('speedlines').style.opacity = me.boost > 0 ? 0.85 : (me.glide ? 0.35 : 0);
  if (!isTouch) drawGauge();
  drawMinimap();
}

// ============================================================
//  Red
// ============================================================
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { $('conn').textContent = '● Conectado'; $('conn').classList.add('ok'); };
  ws.onclose = () => {
    if (offline) return;
    $('conn').textContent = 'Sin conexión con el servidor. Puedes jugar en modo práctica.'; $('conn').classList.remove('ok');
    if (race.state !== 'menu') { toast('Se perdió la conexión con el servidor'); setTimeout(() => location.reload(), 2500); }
  };
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } onMessage(m); };
}
const sendMsg = obj => { if (!offline && ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };
function sendFx(e) { if (!offline) sendMsg({ type: 'fx', ...e }); }

function showScreen(id) {
  for (const s of ['menu', 'lobby', 'results']) $(s).classList.toggle('hidden', s !== id);
  $('hud').classList.toggle('hidden', !!id);
  $('touch').classList.toggle('hidden', !(!id && isTouch));
}

function renderTrackPicker(canPick) {
  const el = $('tracks'); el.innerHTML = '';
  TRACKS.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'track-card t-' + t.theme + (i === trackIndex ? ' sel' : '');
    b.innerHTML = `<b></b><small></small>`; b.querySelector('b').textContent = t.name; b.querySelector('small').textContent = t.desc;
    b.disabled = !canPick && i !== trackIndex;
    b.onclick = () => { if (!canPick) return; if (offline) { loadTrack(i); renderTrackPicker(true); } else sendMsg({ type: 'setTrack', track: i }); };
    el.appendChild(b);
  });
}

function renderLobbyPlayers(players, hostId) {
  const ul = $('lobby-players'); ul.innerHTML = '';
  for (const p of players) {
    const li = document.createElement('li');
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = p.color;
    const nm = document.createElement('span'); nm.textContent = p.name;
    const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = (p.bot ? '🤖 bot' : '') + (p.id === hostId ? '👑 anfitrión ' : '') + (p.id === myId ? '(tú)' : '');
    li.append(dot, nm, tag); ul.appendChild(li);
  }
}

function onMessage(m) {
  switch (m.type) {
    case 'hello': myId = m.id; break;
    case 'joined': race.code = m.code; history.replaceState(null, '', '?sala=' + m.code); break;
    case 'error': toast(m.msg); break;
    case 'lobby': {
      race.hostId = m.hostId; race.players = new Map(m.players.map(p => [p.id, p]));
      if (m.track !== trackIndex) loadTrack(m.track);
      if (m.state === 'lobby') { race.state = 'lobby'; showScreen('lobby'); }
      $('lobby-code').textContent = m.code; $('lobby-title').classList.remove('hidden');
      renderLobbyPlayers(m.players, m.hostId);
      const host = myId === m.hostId;
      renderTrackPicker(host);
      $('btn-start').classList.toggle('hidden', !host); $('btn-start').disabled = m.players.length < 2;
      $('btn-share').classList.remove('hidden'); $('bots-row').classList.add('hidden');
      $('lobby-wait').textContent = host ? (m.players.length < 2 ? 'Comparte el enlace: se necesitan al menos 2 jugadores.' : `${m.players.length} jugadores listos. Elige circuito y empieza.`) : 'Esperando a que el anfitrión elija circuito y empiece…';
      $('btn-back').classList.toggle('hidden', !host); $('results-wait').textContent = host ? '' : 'Esperando al anfitrión…';
      break;
    }
    case 'countdown': startCountdown(m.players, m.ms, m.track); break;
    case 'go': goRace(); break;
    case 'snap': {
      const seen = new Set();
      for (const s of m.players) {
        if (s.id === myId) continue; seen.add(s.id);
        const r = remotes.get(s.id); if (!r) continue;
        Object.assign(r, { tx: s.x, tz: s.z, ty: s.y || 0, trot: s.rot, speed: s.speed, steer: s.steer, drift: s.drift, boost: s.boost, spin: s.spin, shield: s.shield, air: s.air, glide: s.glide, trick: s.trick, falling: s.falling, vy: s.vy || 0, item: s.held || null });
      }
      for (const [id, r] of remotes) if (!m.ranking.includes(id)) { world.scene.remove(r.kart.group); remotes.delete(id); }
      race.ranking = m.ranking;
      break;
    }
    case 'fx': {
      if (m.ev === 'box') { const b = world.itemBoxes[m.i]; if (b && b.mesh.visible) world.breakBox(b); }
      else if (m.ev === 'hit') { const o = items.objs.get(m.id); onItemHit(o ? o.owner : String(m.id).split(':')[0], m.victim, o ? o.ev : 'ball'); items.remove(m.id, true); }
      else if (['missile', 'ball', 'oil'].includes(m.ev)) { items.spawn(m); sfx('launch', m); }
      break;
    }
    case 'finish': if (m.id !== myId) toast(`🏁 ${m.name} ha cruzado la meta (${fmtTime(m.time)})`); else race.finishTime = m.time; break;
    case 'left': if (m.name) toast(`${m.name} ha salido de la sala`); break;
    case 'results': showResults(m.ranking); break;
  }
}

function startCountdown(players, ms, trackIdx) {
  loadTrack(trackIdx);
  race.players = new Map(players.map(p => [p.id, p]));
  spawnRacers(players);
  camYaw = me.rot; camPos.set(me.x - Math.sin(me.rot) * 8, 3.3, me.z - Math.cos(me.rot) * 8);
  race.state = 'countdown'; race.goAt = performance.now() + ms; race.lastCount = 99; race.finishTime = null; race.lapTimes = [];
  $('feed').innerHTML = '';
  race.ranking = players.map(p => p.id);
  showScreen(null);
}
function goRace() { race.state = 'racing'; race.startTime = performance.now(); showMsg('¡YA!', 900); tone(880, 0.4, 0.1); }

function showResults(ranking) {
  race.state = 'results';
  const ol = $('results-list'); ol.innerHTML = '';
  ranking.forEach((p, i) => {
    const li = document.createElement('li');
    const md = document.createElement('span'); md.className = 'medal'; md.textContent = ['🥇', '🥈', '🥉'][i] || (i + 1) + 'º';
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = p.color;
    const nm = document.createElement('span'); nm.textContent = p.name + (p.id === myId ? ' (tú)' : '');
    const tm = document.createElement('span'); tm.className = 'time'; tm.textContent = p.time != null ? fmtTime(p.time) : 'No terminó';
    li.append(md, dot, nm, tm); ol.appendChild(li);
  });
  setTimeout(() => { if (race.state === 'results') showScreen('results'); }, 1500);
}

function sendState() {
  if (!me) return;
  sendMsg({
    type: 'state', x: +me.x.toFixed(2), z: +me.z.toFixed(2), rot: +me.rot.toFixed(3), speed: +me.speed.toFixed(1),
    steer: +me.steer.toFixed(2), drift: me.driftDir, boost: me.boost > 0 ? 1 : 0, spin: me.spin > 0 ? 1 : 0, shield: me.shield > 0 ? 1 : 0,
    y: +me.y.toFixed(2), vy: +me.vy.toFixed(1), air: me.air ? 1 : 0, falling: me.falling ? 1 : 0, glide: me.glide ? 1 : 0, trick: me.trick ? 1 : 0, held: me.rolling > 0 ? '' : (me.item || ''),
    passed: me.passed, frac: +me.frac.toFixed(3)
  });
}

// ============================================================
//  Modo práctica (sin servidor, contra bots)
// ============================================================
function practicePlayers() {
  return [{ id: myId, name: myName, color: myColor, slot: 0, model: myModel, char: myChar },
  ...BOTS.slice(0, race.botCount).map(([name, color, skill], i) => ({ id: 'bot' + i, name, color: color === myColor ? '#f06292' : color, slot: i + 1, bot: true, skill, model: (i * 3 + 1) % MODELS.length, char: (i + 1 + myChar) % CHARACTERS.length }))];
}
function openPracticeLobby() {
  offline = true; myId = 'me'; race.hostId = 'me'; race.state = 'lobby';
  if (ws) { ws.onclose = null; ws.close(); }
  $('lobby-title').classList.add('hidden'); $('btn-share').classList.add('hidden'); $('bots-row').classList.remove('hidden');
  renderLobbyPlayers(practicePlayers(), 'me'); renderTrackPicker(true);
  $('btn-start').classList.remove('hidden'); $('btn-start').disabled = false;
  $('lobby-wait').textContent = 'Modo práctica sin servidor. Elige circuito y número de bots.';
  $('btn-back').classList.remove('hidden'); $('results-wait').textContent = '';
  showScreen('lobby');
}
function startPractice() {
  startCountdown(practicePlayers(), 4000, trackIndex);
  setTimeout(() => { if (race.state === 'countdown') goRace(); }, 4000);
}
function finishPractice() {
  const names = { [myId]: [myName, myColor, me.finishTime] };
  for (const [id, b] of bots) names[id] = [b.name, b.color, b.racer.finishTime];
  computeLocalRanking();
  showResults(race.ranking.map(id => ({ id, name: names[id][0], color: names[id][1], time: getRacer(id).finished ? names[id][2] : null })));
}

// ============================================================
//  Menú
// ============================================================
try { myName = localStorage.getItem('tk_name') || ''; myColor = localStorage.getItem('tk_color') || myColor; } catch { }
$('name').value = myName;
const colorsEl = $('colors');
for (const c of COLORS) {
  const s = document.createElement('div'); s.className = 'swatch' + (c === myColor ? ' sel' : ''); s.style.background = c;
  s.onclick = () => { myColor = c; colorsEl.querySelectorAll('.swatch').forEach(e => e.classList.remove('sel')); s.classList.add('sel'); refreshPreview(); };
  colorsEl.appendChild(s);
}
// ---------- Selector de kart con vista previa 3D ----------
try { myModel = Math.min(MODELS.length - 1, Math.max(0, +(localStorage.getItem('tk_model') || 0))); myChar = Math.min(CHARACTERS.length - 1, Math.max(0, +(localStorage.getItem('tk_char') || 0))); } catch { }
const prevCanvas = $('kart-preview');
const prevRenderer = new THREE.WebGLRenderer({ canvas: prevCanvas, antialias: true, alpha: true });
prevRenderer.setPixelRatio(Math.min(devicePixelRatio, 2)); prevRenderer.outputColorSpace = THREE.SRGBColorSpace; prevRenderer.toneMapping = THREE.ACESFilmicToneMapping; prevRenderer.shadowMap.enabled = true;
const prevScene = new THREE.Scene(), prevCam = new THREE.PerspectiveCamera(30, 440 / 230, 0.1, 100);
prevCam.position.set(4.6, 2.6, 4.6); prevCam.lookAt(0, 1.05, 0);
prevScene.add(new THREE.HemisphereLight(0xffffff, 0x444466, 1.2));
const pl = new THREE.DirectionalLight(0xffffff, 2.5); pl.position.set(4, 8, 5); pl.castShadow = true; prevScene.add(pl);
const rim = new THREE.DirectionalLight(0xff9a50, 1.5); rim.position.set(-6, 3, -5); prevScene.add(rim);
{ const pm = new THREE.PMREMGenerator(prevRenderer); const env = new THREE.Scene(); env.add(new THREE.HemisphereLight(0xffffff, 0x223344, 3)); const b = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x8899aa, side: THREE.BackSide })); env.add(b); prevScene.environment = pm.fromScene(env).texture; }
const floor = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), new THREE.ShadowMaterial({ opacity: 0.35 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; prevScene.add(floor);
let prevKart = null;
function refreshPreview() {
  if (prevKart) prevScene.remove(prevKart.group);
  prevKart = makeKart(myColor, { model: myModel, char: myChar }); prevScene.add(prevKart.group); $('char-name').textContent = CHARACTERS[myChar].name;
  const m = MODELS[myModel];
  $('model-name').textContent = m.name; $('model-desc').textContent = m.desc;
  $('model-stats').innerHTML = ['Velocidad', 'Aceleración', 'Manejo'].map((l, i) => `<span>${l}</span><div class="bar"><i style="width:${m.stats[i] * 20}%"></i></div>`).join('');
  try { localStorage.setItem('tk_model', myModel); } catch { }
}
function refreshChar() { $('char-name').textContent = CHARACTERS[myChar].name; try { localStorage.setItem('tk_char', myChar); } catch { } refreshPreview(); }
$('char-prev').onclick = () => { myChar = (myChar + CHARACTERS.length - 1) % CHARACTERS.length; refreshChar(); };
$('char-next').onclick = () => { myChar = (myChar + 1) % CHARACTERS.length; refreshChar(); };
$('model-prev').onclick = () => { myModel = (myModel + MODELS.length - 1) % MODELS.length; refreshPreview(); };
$('model-next').onclick = () => { myModel = (myModel + 1) % MODELS.length; refreshPreview(); };
function renderPreview(now) {
  if (!prevKart || $('menu').classList.contains('hidden')) return;
  prevKart.spins.forEach(s => s.rotation.x += 0.05);
  animateKart(prevKart, { x: 0, z: 0, y: 0, rot: 0.75 + Math.sin(now * 0.0007) * 0.9, speed: 12, steer: Math.sin(now * 0.001) * 0.6 }, 0.016);
  prevRenderer.render(prevScene, prevCam);
}

const urlCode = new URLSearchParams(location.search).get('sala');
if (urlCode) $('code').value = urlCode.toUpperCase().slice(0, 4);
function savePrefs() { myName = $('name').value.trim() || 'Piloto'; try { localStorage.setItem('tk_name', myName); localStorage.setItem('tk_color', myColor); } catch { } }
$('btn-create').onclick = () => { savePrefs(); sendMsg({ type: 'create', name: myName, color: myColor, model: myModel, char: myChar }); };
$('btn-practice').onclick = () => { savePrefs(); openPracticeLobby(); };
$('btn-join').onclick = () => { const code = $('code').value.trim().toUpperCase(); if (code.length !== 4) return toast('Escribe el código de 4 letras de la sala'); savePrefs(); sendMsg({ type: 'join', code, name: myName, color: myColor, model: myModel, char: myChar }); };
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('btn-join').click(); });
$('btn-start').onclick = () => { if (offline) startPractice(); else sendMsg({ type: 'start' }); };
$('btn-back').onclick = () => { if (offline) openPracticeLobby(); else sendMsg({ type: 'backToLobby' }); };
$('btn-leave').onclick = () => { location.href = location.pathname; };
$('bots-minus').onclick = () => { race.botCount = Math.max(1, race.botCount - 1); $('bots-n').textContent = race.botCount; renderLobbyPlayers(practicePlayers(), 'me'); };
$('bots-plus').onclick = () => { race.botCount = Math.min(9, race.botCount + 1); $('bots-n').textContent = race.botCount; renderLobbyPlayers(practicePlayers(), 'me'); };
$('btn-share').onclick = async () => {
  const url = location.origin + location.pathname + '?sala=' + race.code;
  try { if (navigator.share) await navigator.share({ title: 'Turbo Kart', text: '¡Échame una carrera!', url }); else { await navigator.clipboard.writeText(url); toast('Enlace copiado ✔'); } }
  catch { prompt('Copia este enlace:', url); }
};

// ============================================================
//  Bucle principal
// ============================================================
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });
let last = performance.now(), sendAcc = 0, frameN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const inRace = (race.state === 'countdown' || race.state === 'racing' || race.state === 'results') && me;
  if (inRace) {
    stepRace(dt, now); updateCamera(dt); updateHud(now, dt);
    if (window.__camOverride) { const o = window.__camOverride; camera.position.set(o[0], o[1], o[2]); camera.lookAt(o[3], o[4], o[5]); }
    sendAcc += dt; if (sendAcc >= 0.05) { sendAcc = 0; sendState(); }
  } else menuCamera(now);
  world.update(dt, now, inRace ? me : { x: camera.position.x * 0.3, z: camera.position.z * 0.3 }, { state: race.state, countdownLeft: race.goAt - now, sinceGo: now - race.startTime });
  fx.sparks.update(dt); fx.smoke.update(dt); fx.blasts.update(dt);
  if (inRace) { const near = [...bots.values()].map(b => b.racer).concat([...remotes.values()]).map(o => ({ speed: o.speed, dist: Math.hypot(o.x - me.x, o.z - me.z) })).sort((a, b) => a.dist - b.dist); audio.update(dt, me, lastInp, race.state === 'racing' || race.state === 'countdown', near); }
  else audio.update(dt, me, lastInp, false, []);
  // sombras: se recalculan cada 1-3 fotogramas según la calidad
  frameN++; if (frameN % QUALITY[quality.level].shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
  if (inRace) monitorQuality(dt);
  // nivel de detalle: los karts lejanos no dibujan cara ni etiqueta
  for (const k of [...bots.values()].map(b => b.kart).concat([...remotes.values()].map(r => r.kart))) {
    const d = camera.position.distanceTo(k.group.position), near = d < 60;
    if (k.driver.head.visible !== near) { k.driver.head.visible = near; k.driver.scarf[0].visible = near; }
  }
  renderer.info.reset();
  if (useBloom) composer.render(); else renderer.render(world.scene, camera);
  renderPreview(now);
}

loadTrack(0);
applyQuality();
refreshPreview();
if (window.TK_STANDALONE) {
  $('conn').textContent = 'Versión de prueba sin servidor: solo modo práctica.';
  $('btn-create').classList.add('hidden'); document.querySelector('.join-row').classList.add('hidden');
} else connect();
requestAnimationFrame(frame);
window.__tk = { quality, info() { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries }; }, camSnap() { camYaw = me.rot; camPos.set(me.x - Math.sin(me.rot) * 9, me.y + 6, me.z - Math.cos(me.rot) * 9); }, get boxes() { return world.itemBoxes; }, race, get me() { return me; }, bots, remotes, get items() { return items; }, loadTrack, get track() { return track; } };
