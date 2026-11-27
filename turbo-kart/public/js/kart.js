// ============================================================
//  Kart: 4 modelos 3D + física arcade (derrape, turbo, muros,
//  choques, rampas con truco y vuelo con ala delta)
// ============================================================
import * as THREE from 'three';
import { CHECKPOINTS, LAPS, SEG } from './tracks.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = THREE.MathUtils.clamp;

export const MODELS = [
  { name: 'Clásico', desc: 'Equilibrado en todo', stats: [3, 3, 3], mods: { speed: 1, accel: 1, turn: 1, offroad: 1, drift: 1 } },
  { name: 'Fórmula', desc: 'Máxima velocidad punta', stats: [5, 2, 3], mods: { speed: 1.045, accel: 0.9, turn: 0.97, offroad: 0.9, drift: 1 } },
  { name: 'Buggy', desc: 'Acelera fuerte y domina fuera de pista', stats: [2, 5, 3], mods: { speed: 0.97, accel: 1.15, turn: 1, offroad: 1.4, drift: 0.95 } },
  { name: 'Cohete', desc: 'El mejor girando y derrapando', stats: [3, 3, 5], mods: { speed: 0.99, accel: 1, turn: 1.09, offroad: 0.95, drift: 1.18 } }
];

export const CHARACTERS = [
  { name: 'Leo', skin: '#f1c27d', hair: '#3b2314', iris: '#3a6ea5', style: 'spiky' },
  { name: 'Sofía', skin: '#e0ac69', hair: '#8a3a12', iris: '#5b3a1a', style: 'ponytail' },
  { name: 'Kenji', skin: '#f5d0a9', hair: '#141414', iris: '#2b1d14', style: 'bowl' },
  { name: 'Amara', skin: '#8d5524', hair: '#1a1a1a', iris: '#3b2416', style: 'puffs' },
  { name: 'Max', skin: '#ffdbac', hair: '#e0b04a', iris: '#2e8b57', style: 'spiky', freckles: true },
  { name: 'Bruno', skin: '#c68642', hair: '#3d3d3d', iris: '#3b2416', style: 'bald', mustache: true }
];

// Materiales compartidos por clase (el color va en cada vértice) → todos los karts usan los mismos 4 materiales
const CLASS_MATS = {
  matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
  gloss: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.7 }),
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 1 }),
  basic: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
};
function classOf(m) {
  if (m.map || m.transmission || (m.transparent && m.opacity < 1) || m.isShaderMaterial || m.side === THREE.DoubleSide && !m.isMeshBasicMaterial) return null;
  if (m.isMeshBasicMaterial) return 'basic';
  if (m.metalness > 0.7) return 'metal';
  if (m.clearcoat > 0 || m.roughness < 0.3) return 'gloss';
  return 'matte';
}
// Fusiona todas las mallas estáticas de un grupo: una malla por clase de material
export function bake(root, skip = []) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map(), gone = [];
  root.traverse(o => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    for (let q = o; q && q !== root; q = q.parent) if (skip.includes(q)) return;
    const cls = classOf(o.material);
    const key = cls || o.material.uuid;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.clearGroups();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const c = o.material.color || new THREE.Color(1, 1, 1), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (!buckets.has(key)) buckets.set(key, { mat: cls ? CLASS_MATS[cls] : o.material, geos: [], cls });
    buckets.get(key).geos.push(g);
    gone.push(o);
  });
  gone.forEach(o => o.parent.remove(o));
  for (const { mat, geos, cls } of buckets.values()) {
    const merged = mergeGeometries(geos);
    if (!cls) merged.deleteAttribute('color');
    const m = new THREE.Mesh(merged, mat); m.castShadow = true; root.add(m);
  }
}

// Piloto con cara: casco abierto, gafas, ojos que parpadean, cejas, boca, pelo y bufanda
function makeDriver(ch, suitColor, helmetMat, seat) {
  const C = CHARACTERS[ch] || CHARACTERS[0];
  const [sx, sy, sz] = seat;
  const root = new THREE.Group();
  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });
  const skin = std(C.skin, { roughness: 0.55 }), skinD = std(new THREE.Color(C.skin).multiplyScalar(0.85)), hair = std(C.hair, { roughness: 0.8 });
  const suit = std(suitColor, { roughness: 0.7 }), white = std(0xffffff, { roughness: 0.3 }), black = std(0x111111, { roughness: 0.2 });
  const glove = std(0x222222), mouthM = std(0x7a1f1f), iris = std(C.iris, { roughness: 0.2 }), cheekM = std(0xff8a8a, { transparent: true, opacity: 0.45 });
  const add = (geo, mat, x, y, z, parent = root) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  // cuerpo
  add(new THREE.CapsuleGeometry(0.34, 0.4, 4, 12), suit, sx, sy + 0.5, sz);
  add(new THREE.TorusGeometry(0.33, 0.04, 6, 20).rotateX(Math.PI / 2), white, sx, sy + 0.62, sz);
  add(new THREE.CircleGeometry(0.1, 16), white, sx, sy + 0.72, sz + 0.345);
  for (const s of [-1, 1]) {
    const arm = add(new THREE.CapsuleGeometry(0.1, 0.48, 3, 8), suit, sx + s * 0.33, sy + 0.42, sz + 0.4); arm.rotation.x = 1.05; arm.rotation.z = -s * 0.3;
    add(new THREE.SphereGeometry(0.11, 10, 8), glove, sx + s * 0.22, sy + 0.32, sz + 0.78);
  }
  add(new THREE.CylinderGeometry(0.13, 0.15, 0.18, 10), skin, sx, sy + 0.86, sz);
  // cabeza (grupo animado: gira con el volante)
  const head = new THREE.Group(); head.position.set(sx, sy + 1.18, sz + 0.02); root.add(head);
  const face = new THREE.Group(); head.add(face);
  const h = add(new THREE.SphereGeometry(0.42, 28, 20), skin, 0, 0, 0, face); h.scale.set(1, 1.04, 0.97);
  for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.09, 10, 8), skin, s * 0.41, -0.02, -0.02, face);
  // casco abierto: casquete superior + nuca, con raya y gafas en la frente
  add(new THREE.SphereGeometry(0.47, 28, 16, 0, Math.PI * 2, 0, 1.05), helmetMat, 0, 0.02, -0.02, face);
  add(new THREE.SphereGeometry(0.47, 28, 16, Math.PI, Math.PI, 0, 2.15), helmetMat, 0, 0.02, -0.02, face);
  add(new THREE.TorusGeometry(0.47, 0.03, 6, 32, Math.PI).rotateY(Math.PI / 2).rotateZ(0), white, 0, 0.02, -0.02, face).rotation.set(0, 0, Math.PI / 2);
  for (const s of [-1, 1]) {
    add(new THREE.TorusGeometry(0.1, 0.03, 8, 18), black, s * 0.13, 0.33, 0.33, face).rotation.x = -0.55;
    add(new THREE.CircleGeometry(0.085, 16), std(0x8fd3ff, { metalness: 0.6, roughness: 0.05 }), s * 0.13, 0.33, 0.335, face).rotation.x = -0.55;
  }
  add(new THREE.BoxGeometry(0.06, 0.035, 0.05), black, 0, 0.34, 0.34, face);
  // ojos con iris, pupila y brillo
  for (const s of [-1, 1]) {
    const e = add(new THREE.SphereGeometry(0.085, 16, 12), white, s * 0.14, 0.04, 0.35, face); e.scale.set(1, 1.3, 0.55);
    add(new THREE.SphereGeometry(0.052, 12, 10), iris, s * 0.14, 0.035, 0.392, face).scale.z = 0.5;
    add(new THREE.SphereGeometry(0.03, 10, 8), black, s * 0.14, 0.035, 0.405, face).scale.z = 0.5;
    add(new THREE.SphereGeometry(0.014, 6, 6), white, s * 0.14 + 0.018, 0.06, 0.414, face);
    const brow = add(new THREE.BoxGeometry(0.15, 0.035, 0.03), hair, s * 0.14, 0.18, 0.37, face); brow.rotation.z = -s * 0.18;
    add(new THREE.CircleGeometry(0.06, 14), cheekM, s * 0.23, -0.1, 0.33, face).rotation.y = s * 0.55;
    if (C.freckles) for (let k = 0; k < 3; k++) add(new THREE.SphereGeometry(0.012, 5, 4), skinD, s * (0.2 + k * 0.03), -0.05 - (k % 2) * 0.03, 0.37, face);
  }
  add(new THREE.SphereGeometry(0.055, 10, 8), skinD, 0, -0.04, 0.42, face);
  const smile = add(new THREE.TorusGeometry(0.09, 0.02, 6, 14, Math.PI), mouthM, 0, -0.14, 0.385, face); smile.rotation.z = Math.PI;
  if (C.mustache) for (const s of [-1, 1]) { const m = add(new THREE.SphereGeometry(0.07, 10, 8), hair, s * 0.065, -0.09, 0.4, face); m.scale.set(1.3, 0.55, 0.6); m.rotation.z = s * 0.3; }
  // pelo según estilo
  if (C.style === 'spiky') {
    for (let k = 0; k < 9; k++) { const a = Math.PI * (0.55 + k * 0.11); const c = add(new THREE.ConeGeometry(0.08, 0.3, 6), hair, Math.cos(a) * 0.42, -0.08 + (k % 2) * 0.05, Math.sin(a) * 0.42 - 0.03, face); c.rotation.set(Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1); }
    for (let k = -1; k <= 1; k++) { const c = add(new THREE.ConeGeometry(0.06, 0.18, 5), hair, k * 0.1, 0.24, 0.38, face); c.rotation.x = 2.2; }
  } else if (C.style === 'ponytail') {
    const pt = add(new THREE.CapsuleGeometry(0.1, 0.4, 4, 8), hair, 0, -0.08, -0.55, face); pt.rotation.x = 0.7;
    add(new THREE.TorusGeometry(0.07, 0.025, 6, 12), std(0xff4081), 0, 0.03, -0.46, face).rotation.x = 0.7;
    for (const s of [-1, 1]) add(new THREE.CapsuleGeometry(0.05, 0.18, 3, 6), hair, s * 0.32, 0.08, 0.27, face).rotation.z = s * 0.25;
  } else if (C.style === 'bowl') {
    add(new THREE.SphereGeometry(0.445, 24, 12, 0, Math.PI * 2, 0, 1.75), hair, 0, 0.01, -0.01, face).scale.z = 0.98;
    add(new THREE.BoxGeometry(0.46, 0.08, 0.05), hair, 0, 0.21, 0.4, face);
  } else if (C.style === 'puffs') {
    for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.2, 14, 10), hair, s * 0.42, 0.18, -0.08, face);
  }
  // párpados (se muestran al parpadear) y boca de sorpresa (al recibir un golpe)
  const lids = new THREE.Group(); face.add(lids);
  for (const s of [-1, 1]) { const l = add(new THREE.SphereGeometry(0.092, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), skin, s * 0.14, 0.04, 0.35, lids); l.scale.set(1, 1.35, 0.6); }
  lids.visible = false;
  const mouthO = add(new THREE.SphereGeometry(0.06, 12, 10), mouthM, 0, -0.15, 0.39, face); mouthO.scale.set(1, 1.2, 0.4); mouthO.visible = false;
  // bufanda al viento
  const scarf = new THREE.Group(); scarf.position.set(sx, sy + 0.82, sz - 0.25); root.add(scarf);
  const scarfM = std(new THREE.Color(suitColor).offsetHSL(0.5, 0, 0));
  let prev = scarf; const segs = [];
  for (let k = 0; k < 2; k++) { const seg = new THREE.Group(); seg.position.z = k ? -0.38 : 0; prev.add(seg); add(new THREE.BoxGeometry(0.22, 0.03, 0.4), scarfM, 0, 0, -0.19, seg); segs.push(seg); prev = seg; }
  bake(face, [lids, mouthO, smile]); bake(lids);
  return { root, head, lids, mouthO, smileMesh: smile, scarf: segs };
}

// ---------- utilidades de modelado ----------
// Perfil lateral (z, y) extruido a lo ancho (eje x) con bordes redondeados
function side(points, width, mat, bevel = 0.08) {
  const s = new THREE.Shape();
  points.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  const d = Math.max(0.02, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
  g.rotateY(-Math.PI / 2); g.translate(d / 2, 0, 0); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
}
function tube(a, b, r, mat) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), len = va.distanceTo(vb);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  m.castShadow = true; return m;
}

// Burbuja de escudo con efecto fresnel (brilla en los bordes)
const shieldMat = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { t: { value: 0 }, col: { value: new THREE.Color(0x55ccff) } },
  vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }',
  fragmentShader: 'uniform float t; uniform vec3 col; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ float f = pow(1.0-abs(dot(vN,vV)),2.5); float hex = step(0.92, fract(vP.y*3.0 - t*0.8)) * 0.35; gl_FragColor = vec4(col*(f*1.6+hex+0.05), f*0.9+hex); }'
});

function makeGlider(color) {
  const g = new THREE.Group();
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = color; x.fillRect(0, 0, 128, 128); x.fillStyle = 'rgba(255,255,255,.85)'; for (let i = 0; i < 128; i += 32) x.fillRect(i, 0, 12, 128);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const shape = new THREE.Shape(); shape.moveTo(0, 1.9); shape.lineTo(-3.9, -1.3); shape.quadraticCurveTo(0, -0.5, 3.9, -1.3); shape.closePath();
  const wing = new THREE.Mesh(new THREE.ShapeGeometry(shape, 12), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.6 }));
  wing.rotation.x = -Math.PI / 2 - 0.32; wing.castShadow = true;
  const frame = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.8, roughness: 0.3 });
  g.add(wing, tube([0, 0, 1.6], [0, 0, -0.6], 0.05, frame), tube([-3.3, 0, -1.05], [3.3, 0, -1.05], 0.04, frame),
    tube([0, 0, 0.2], [0.45, -1.1, -0.2], 0.035, frame), tube([0, 0, 0.2], [-0.45, -1.1, -0.2], 0.035, frame));
  g.position.set(0, 3.3, -0.3); g.scale.setScalar(0.001); g.visible = false;
  return g;
}

// Objeto que el kart lleva en la mano/detrás mientras no lo usa
export function makeHeld(type) {
  const g = new THREE.Group();
  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, ...o });
  if (type === 'missile') { g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.2, 12).rotateX(Math.PI / 2), std(0xd32f2f, { metalness: 0.5 }))); const tip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 12).rotateX(Math.PI / 2), std(0xeeeeee)); tip.position.z = -0.8; g.add(tip); }
  else if (type === 'ball') g.add(new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 14), new THREE.MeshPhysicalMaterial({ color: 0x1faa4a, clearcoat: 1, roughness: 0.15 })));
  else if (type === 'oil') { g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 16), std(0x263238, { metalness: 0.6 }))); const band = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.15, 16), std(0xffb300)); g.add(band); }
  else if (type === 'shield') g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), std(0x4fc3ff, { emissive: 0x1565c0, emissiveIntensity: 0.6, metalness: 0.4 })));
  else if (type === 'turbo') { g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 14), std(0xffc107, { metalness: 0.7 }))); const cap = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), std(0xff5722, { emissive: 0xff3d00, emissiveIntensity: 0.7 })); cap.position.y = 0.45; g.add(cap); }
  g.traverse(o => { o.castShadow = true; });
  return g;
}

// ---------- Modelos ----------
export function makeKart(color, { model = 0, lights = false, char = 0 } = {}) {
  const group = new THREE.Group();
  const body = new THREE.Group(); group.add(body);
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.35, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.7 });
  const paint2 = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color).multiplyScalar(0.55), metalness: 0.4, roughness: 0.35, clearcoat: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.6 });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.3, metalness: 0.5 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xd0d4da, metalness: 1, roughness: 0.18 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.5 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x9fd8ff, metalness: 0, roughness: 0.02, transmission: 0.7, transparent: true, opacity: 0.45, thickness: 0.2 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6d8, toneMapped: false }), tailMat = new THREE.MeshBasicMaterial({ color: 0xff1a1a, toneMapped: false });
  const add = (o, x = 0, y = 0, z = 0, parent = body) => { o.position.set(x, y, z); o.traverse?.(c => { if (c.isMesh) c.castShadow = true; }); parent.add(o); return o; };
  const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  let wheels, seat = [0, 1.0, -0.4], exhaust = [];

  if (model === 1) { // ---------- FÓRMULA ----------
    add(side([[-1.9, 0.28], [2.5, 0.28], [2.6, 0.38], [1.2, 0.66], [0.35, 0.82], [0.15, 1.02], [-1.25, 1.1], [-1.9, 0.72]], 0.95, paint));
    add(side([[-1.5, 1.0], [-0.35, 1.0], [-0.5, 1.75], [-1.05, 1.82], [-1.5, 1.35]], 0.42, paint2));
    for (const s of [-1, 1]) add(side([[-1.25, 0.28], [0.75, 0.28], [0.55, 0.72], [-1.1, 0.78]], 0.5, paint), s * 0.72);
    add(box(2.5, 0.06, 0.5, carbon), 0, 0.34, 2.35); for (const s of [-1, 1]) add(box(0.06, 0.32, 0.6, paint), s * 1.24, 0.45, 2.35);
    add(box(2.0, 0.06, 0.45, carbon), 0, 1.72, -1.75); add(box(2.0, 0.05, 0.32, paint), 0, 1.92, -1.7); for (const s of [-1, 1]) add(box(0.06, 0.7, 0.7, carbon), s * 1.0, 1.6, -1.72);
    add(box(0.18, 0.06, 1.6, white), 0, 0.72, 1.3).rotation.x = -0.2;
    exhaust = [[0, 0.75, -1.95]];
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.35, 12).rotateX(Math.PI / 2), metal), 0, 0.75, -1.95);
    wheels = [[-0.98, 0.4, 1.55, 0.4, 0.34, true], [0.98, 0.4, 1.55, 0.4, 0.34, true], [-1.02, 0.52, -1.2, 0.52, 0.6, false], [1.02, 0.52, -1.2, 0.52, 0.6, false]];
    seat = [0, 0.98, -0.35];
  } else if (model === 2) { // ---------- BUGGY ----------
    add(side([[-1.55, 0.62], [1.55, 0.62], [1.95, 0.95], [1.5, 1.22], [0.35, 1.25], [0.05, 0.98], [-1.0, 0.98], [-1.55, 1.3]], 1.55, paint));
    add(box(1.7, 0.28, 3.4, dark), 0, 0.55, 0.05);
    const cage = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, metalness: 0.7, roughness: 0.35 });
    for (const s of [-1, 1]) { add(tube([s * 0.7, 1.0, 0.35], [s * 0.55, 2.55, -0.25], 0.06, cage)); add(tube([s * 0.55, 2.55, -0.25], [s * 0.7, 1.0, -1.1], 0.06, cage)); }
    add(tube([-0.55, 2.55, -0.25], [0.55, 2.55, -0.25], 0.06, cage));
    add(tube([-0.8, 0.85, 2.05], [0.8, 0.85, 2.05], 0.07, metal)); for (const s of [-1, 1]) add(tube([s * 0.6, 0.6, 1.8], [s * 0.6, 1.15, 2.05], 0.06, metal));
    const bar = box(1.0, 0.16, 0.18, dark); add(bar, 0, 2.62, -0.2);
    for (let i = -1; i <= 1; i++) add(new THREE.Mesh(new THREE.CircleGeometry(0.11, 12), headMat), i * 0.3, 2.62, -0.1);
    const spare = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.16, 8, 16), dark); add(spare, 0, 1.45, -1.72);
    for (const s of [-1, 1]) for (const z of [1.25, -1.15]) add(tube([s * 0.75, 0.6, z], [s * 1.15, 0.72, z], 0.05, metal));
    exhaust = [[-0.45, 1.0, -1.65], [0.45, 1.0, -1.65]];
    for (const [x, y, z] of exhaust) add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.5, 10).rotateX(Math.PI / 2), metal), x, y, z);
    wheels = [[-1.2, 0.66, 1.25, 0.66, 0.55, true], [1.2, 0.66, 1.25, 0.66, 0.55, true], [-1.22, 0.68, -1.15, 0.68, 0.6, false], [1.22, 0.68, -1.15, 0.68, 0.6, false]];
    seat = [0, 1.28, -0.35];
  } else if (model === 3) { // ---------- COHETE ----------
    const prof = []; for (let i = 0; i <= 16; i++) { const t = i / 16, z = -1.9 + t * 4.1; const r = 0.08 + 0.62 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.15)), 0.6) * (t > 0.9 ? 1 - (t - 0.9) * 6 : 1); prof.push(new THREE.Vector2(Math.max(0.05, r), z)); }
    const fus = new THREE.Mesh(new THREE.LatheGeometry(prof, 28).rotateX(Math.PI / 2), paint); fus.scale.set(1.15, 0.85, 1); add(fus, 0, 0.88, 0);
    add(box(0.12, 0.02, 3.4, white), 0, 1.42, 0.1);
    for (const a of [0, 2.1, -2.1]) { const fin = side([[-1.95, 0], [-0.9, 0], [-1.4, 0.95], [-2.05, 1.0]], 0.08, paint2, 0.03); const h = new THREE.Group(); h.add(fin); h.rotation.z = a; h.position.set(0, 0.88, 0); body.add(h); }
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), glass); canopy.scale.set(1, 0.9, 1.5); add(canopy, 0, 1.38, -0.3);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.5, 18, 1, true).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd0d4da, metalness: 1, roughness: 0.15, side: THREE.DoubleSide })); add(nozzle, 0, 0.88, -2.05);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), new THREE.MeshBasicMaterial({ color: 0x66e0ff, toneMapped: false })); glow.rotation.y = Math.PI; add(glow, 0, 0.88, -2.0);
    for (const s of [-1, 1]) for (const z of [1.25, -1.1]) add(side([[z - 0.55, 0.3], [z + 0.55, 0.3], [z + 0.4, 0.75], [z - 0.45, 0.75]], 0.3, paint2, 0.05), s * 1.0);
    exhaust = [[0, 0.88, -2.2]];
    wheels = [[-1.05, 0.4, 1.25, 0.4, 0.36, true], [1.05, 0.4, 1.25, 0.4, 0.36, true], [-1.08, 0.44, -1.1, 0.44, 0.42, false], [1.08, 0.44, -1.1, 0.44, 0.42, false]];
    seat = [0, 1.05, -0.3];
  } else { // ---------- CLÁSICO ----------
    add(side([[-1.75, 0.32], [1.85, 0.32], [2.05, 0.5], [1.25, 0.82], [0.45, 0.9], [0.25, 1.15], [-0.95, 1.18], [-1.3, 1.02], [-1.75, 0.9]], 1.3, paint));
    for (const s of [-1, 1]) add(side([[-1.15, 0.3], [0.95, 0.3], [0.75, 0.78], [-1.05, 0.84]], 0.5, paint2), s * 0.92);
    add(box(2.3, 0.1, 0.5, carbon), 0, 0.45, 2.05); for (const s of [-1, 1]) add(box(0.08, 0.3, 0.55, paint), s * 1.13, 0.5, 2.05);
    add(box(2.15, 0.07, 0.6, paint), 0, 1.62, -1.58); for (const s of [-1, 1]) add(box(0.08, 0.5, 0.12, dark), s * 0.6, 1.33, -1.5);
    add(box(0.3, 0.02, 2.2, white), 0, 0.88, 1.0).rotation.x = -0.12;
    exhaust = [[-0.35, 0.9, -1.85], [0.35, 0.9, -1.85]];
    for (const [x, y, z] of exhaust) add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.55, 12).rotateX(Math.PI / 2), metal), x, y, z);
    wheels = [[-1.05, 0.42, 1.2, 0.42, 0.38, true], [1.05, 0.42, 1.2, 0.42, 0.38, true], [-1.12, 0.5, -1.15, 0.5, 0.52, false], [1.12, 0.5, -1.15, 0.5, 0.52, false]];
  }

  // Faros y pilotos traseros
  for (const s of [-1, 1]) {
    add(new THREE.Mesh(new THREE.CircleGeometry(0.12, 12), headMat), s * 0.42, model === 2 ? 1.05 : 0.65, model === 1 ? 2.45 : model === 2 ? 1.92 : 1.98);
    const tl = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.1), tailMat); tl.rotation.y = Math.PI; add(tl, s * 0.45, model === 2 ? 1.1 : 0.85, model === 3 ? -1.75 : -1.82);
  }

  // Piloto
  const driver = makeDriver(char, new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55), paint, seat);
  body.add(driver.root);

  // Ruedas: pivote (dirección) -> giro (rodar) -> neumático + llanta
  const spins = [], fronts = [];
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 });
  for (const [x, y, z, r, w, front] of wheels) {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); group.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 20).rotateZ(Math.PI / 2), tireMat);
    const tread = new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, 0.035, 4, 20).rotateY(Math.PI / 2), tireMat);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.6, r * 0.6, w + 0.02, 6).rotateZ(Math.PI / 2), metal);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.22, w + 0.04, 10).rotateZ(Math.PI / 2), paint);
    tire.castShadow = true; spin.add(tire, tread, rim);
    bake(spin); spins.push(spin); if (front) fronts.push(pivot);
  }

  const shield = new THREE.Mesh(new THREE.SphereGeometry(2.8, 32, 20), shieldMat());
  shield.position.y = 1.2; shield.visible = false; group.add(shield);
  const glider = makeGlider(color); body.add(glider);
  bake(body, [glider, driver.head, driver.scarf[0]]);
  const heldAnchor = new THREE.Group(); heldAnchor.position.set(0, 1.0, -2.4); group.add(heldAnchor);

  if (lights) {
    const spot = new THREE.SpotLight(0xfff1d0, 120, 70, 0.55, 0.6, 1.6);
    spot.position.set(0, 1.0, 1.9); spot.target.position.set(0, 0, 18); group.add(spot, spot.target);
  }
  return { group, body, spins, fronts, shield, glider, heldAnchor, driver, blinkT: 1 + Math.random() * 3, held: null, heldType: null, exhaust, yawOff: 0, roll: 0, pitch: 0, trickRot: 0, gliderOpen: 0 };
}

export function makeTag(name, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,12,18,.65)'; g.beginPath(); g.roundRect(4, 8, 248, 48, 24); g.fill();
  g.fillStyle = color; g.beginPath(); g.arc(32, 32, 10, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 28px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(name, 52, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, sizeAttenuation: false, transparent: true, opacity: 0.9 }));
  s.scale.set(0.16, 0.04, 1); s.position.y = 3.6;
  return s;
}

// Actualiza la parte visual del kart a partir de su estado
export function animateKart(k, st, dt) {
  const hopY = st.hop > 0 ? Math.sin(st.hop / 0.35 * Math.PI) * 0.35 : 0;
  k.group.position.set(st.x, (st.y || 0) + hopY, st.z);
  k.group.rotation.y = st.rot;
  const spinYaw = st.spinAng || 0;
  k.yawOff += ((-(st.driftDir || 0) * 0.38) - k.yawOff) * Math.min(1, dt * 8);
  k.body.rotation.y = k.yawOff + spinYaw;
  k.roll += (((st.steer || 0) * 0.07 * Math.min(1, Math.abs(st.speed) / 30)) - k.roll) * Math.min(1, dt * 8);
  // cabeceo en el aire (morro arriba al subir, abajo al caer) + vuelta de campana en el truco
  const pitchT = st.air ? clamp(-(st.vy || 0) * 0.025, -0.35, 0.35) : 0;
  k.pitch += (pitchT - k.pitch) * Math.min(1, dt * 6);
  if (st.trick) k.trickRot = Math.min(Math.PI * 2, k.trickRot + dt * 16); else k.trickRot = 0;
  k.body.rotation.x = k.pitch;
  k.body.rotation.z = k.roll + (st.trick ? k.trickRot : 0);
  for (const s of k.spins) s.rotation.x += st.speed * dt / 0.46;
  for (const f of k.fronts) f.rotation.y = -(st.steer || 0) * 0.42 + k.yawOff * 0.5 + spinYaw;
  // cara: mira hacia donde gira, parpadea, pone cara de susto al recibir un golpe, bufanda ondeando
  const d = k.driver;
  if (d) {
    d.head.rotation.y += ((-(st.steer || 0) * 0.45 + (st.spinAng ? Math.sin(st.spinAng * 2) * 0.5 : 0)) - d.head.rotation.y) * Math.min(1, dt * 6);
    d.head.rotation.x = st.air ? -0.15 : 0;
    k.blinkT -= dt; if (k.blinkT < 0) { d.lids.visible = true; if (k.blinkT < -0.12) { d.lids.visible = false; k.blinkT = 2 + Math.random() * 3; } }
    const scared = (st.spin || 0) > 0 || st.falling;
    d.mouthO.visible = !!scared; if (d.smileMesh) d.smileMesh.visible = !scared;
    const tt = performance.now() * 0.012, sp = Math.min(1, Math.abs(st.speed) / 40);
    d.scarf.forEach((sg, i) => { sg.rotation.x = 0.25 + Math.sin(tt + i * 0.9) * 0.25 * sp - (1 - sp) * 0.8 * (i === 0 ? 1 : 0.3); sg.rotation.y = Math.sin(tt * 0.7 + i) * 0.15 * sp; });
  }
  k.shield.visible = (st.shield || 0) > 0;
  if (k.shield.visible) k.shield.material.uniforms.t.value = performance.now() * 0.001;
  // ala delta: se despliega con un pequeño rebote
  const target = st.glide ? 1 : 0;
  k.gliderOpen += (target - k.gliderOpen) * Math.min(1, dt * (target ? 5 : 8));
  k.glider.visible = k.gliderOpen > 0.02;
  if (k.glider.visible) { const s = k.gliderOpen * (1 + Math.sin(k.gliderOpen * Math.PI) * 0.15); k.glider.scale.set(s, s, s); k.glider.rotation.z = -(st.steer || 0) * 0.25; }
  // objeto que lleva
  const ht = st.rolling > 0 ? null : (st.item || null);
  if (ht !== k.heldType) {
    if (k.held) k.heldAnchor.remove(k.held);
    k.held = ht ? makeHeld(ht) : null; k.heldType = ht;
    if (k.held) { k.held.scale.setScalar(0.01); k.heldAnchor.add(k.held); }
  }
  if (k.held) { const s = Math.min(1, k.held.scale.x + dt * 5); k.held.scale.setScalar(s); k.held.rotation.y += dt * 2; k.held.position.y = Math.sin(performance.now() * 0.006) * 0.1; }
}

// ---------- Física ----------
export class Racer {
  constructor(id, track, model = 0, char = 0) { this.char = char; this.id = id; this.track = track; this.mods = MODELS[model]?.mods || MODELS[0].mods; this.model = model; this.reset(0); }
  reset(slot) {
    const g = this.track.gridPos(slot);
    Object.assign(this, {
      x: g.x, z: g.z, y: 0, vy: 0, air: false, glide: false, falling: false, rescue: 0, trick: false, canTrick: false, onRamp: null, prevDrift: false,
      rot: g.rot, speed: 0, steer: 0, boost: 0, driftDir: 0, driftCharge: 0, hop: 0,
      idx: g.idx, nextCp: 0, passed: 0, frac: 0, offroad: false, finished: false, finishTime: null,
      wrong: false, spin: 0, spinAng: 0, shield: 0, item: null, rolling: 0, wallHit: 0, events: [], ringCd: {}
    });
  }
  hit() {
    if (this.shield > 0) { this.shield = 0; this.events.push('shieldBreak'); return false; }
    this.spin = 1.3; this.speed *= 0.25; this.driftDir = 0; this.driftCharge = 0; this.boost = 0;
    if (this.glide) { this.glide = false; }
    this.events.push('spin'); return true;
  }
  step(dt, inp, canMove, others) {
    const tr = this.track, M = this.mods;
    if (this.spin > 0) { this.spin -= dt; this.spinAng += dt * 14; inp = { throttle: 0, brake: 0, steer: 0, drift: false }; if (this.spin <= 0) this.spinAng = 0; }
    if (this.rescue > 0) this.rescue -= dt;
    if (!canMove || this.rescue > 0 || this.falling) inp = { throttle: 0, brake: this.finished ? 0.3 : 0, steer: 0, drift: false };
    if (inp.smoothed) this.steer = inp.steer;
    else this.steer += (inp.steer - this.steer) * Math.min(1, dt * (inp.analog ? 18 : 9));
    const driftPressed = inp.drift && !this.prevDrift; this.prevDrift = inp.drift;

    // Aceleración (en el aire se conserva la velocidad)
    const maxS = (this.boost > 0 ? 64 : (this.offroad ? 20 * M.offroad : 46)) * M.speed;
    if (!this.air) {
      if (inp.throttle) this.speed += (this.boost > 0 ? 70 : 24) * M.accel * dt * (this.speed < 15 ? 1.4 : 1);
      if (inp.brake) this.speed -= (this.speed > 0 ? 48 : 16) * dt;
      if (!inp.throttle && !inp.brake) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), (this.spin > 0 ? 40 : 9) * dt);
      if (this.speed > maxS) this.speed = Math.max(maxS, this.speed - (this.offroad ? 55 : 30) * dt);
    } else if (this.boost > 0 && this.speed < maxS) this.speed += 30 * dt;
    this.speed = Math.max(-14, this.speed);

    // Derrape → mini-turbo
    if (canMove && !this.air && inp.drift && this.driftDir === 0 && Math.abs(inp.steer) > 0 && this.speed > 16 && !this.offroad && this.spin <= 0) {
      this.driftDir = Math.sign(inp.steer); this.driftCharge = 0; this.hop = 0.35;
    }
    if (this.driftDir !== 0) {
      if (!inp.drift || this.speed < 10 || this.offroad || this.air) {
        if (!inp.drift && this.driftCharge > 0.8 && !this.offroad) { this.boost = this.driftCharge > 1.9 ? 1.4 : 0.75; this.events.push('miniturbo'); }
        this.driftDir = 0; this.driftCharge = 0;
      } else this.driftCharge += dt * M.drift * (Math.sign(inp.steer) === this.driftDir ? 1.35 : 0.75);
    }
    this.hop = Math.max(0, this.hop - dt * 2.2);
    this.boost = Math.max(0, this.boost - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.wallHit = Math.max(0, this.wallHit - dt);

    // Giro (en el aire se puede corregir, con el ala delta bastante)
    const sf = clamp(Math.abs(this.speed) / 10, 0, 1) * Math.sign(this.speed || 1);
    let turn = this.driftDir !== 0
      ? this.driftDir * (0.95 + 0.6 * this.steer * this.driftDir) * 1.5
      : this.steer * 2.05 * (1 - Math.min(Math.abs(this.speed) / 100, 0.35));
    turn *= M.turn * (this.air ? (this.glide ? 0.75 : 0.45) : 1);
    this.rot -= turn * sf * dt;

    // Movimiento
    const fx = Math.sin(this.rot), fz = Math.cos(this.rot);
    this.x += fx * this.speed * dt; this.z += fz * this.speed * dt;
    if (this.driftDir !== 0) { this.x += fz * this.driftDir * this.speed * 0.12 * dt; this.z += -fx * this.driftDir * this.speed * 0.12 * dt; }

    // Muros del circuito
    this.idx = tr.nearest(this.x, this.z, this.idx, 30);
    let lat = tr.lateral(this.x, this.z, this.idx);
    const lim = tr.WALL - 1.25;
    if (Math.abs(lat) > lim && !this.falling && !tr.noWall(this.idx, Math.sign(lat))) {
      const side = Math.sign(lat), r = tr.rights[this.idx], t = tr.tangents[this.idx];
      this.x -= r.x * (Math.abs(lat) - lim) * side; this.z -= r.z * (Math.abs(lat) - lim) * side;
      const impact = Math.abs(fx * r.x + fz * r.z);
      if (this.wallHit <= 0 && Math.abs(this.speed) > 6) { this.events.push(impact > 0.35 ? 'wallHard' : 'wallSoft'); this.wallHit = 0.25; }
      this.speed *= 1 - Math.min(0.75, impact * 1.1) * Math.min(1, dt * 20);
      const along = fx * t.x + fz * t.z >= 0 ? 1 : -1;
      const target = Math.atan2(t.x * along, t.z * along) + side * 0.12 * along;
      const d = ((target - this.rot + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      this.rot += d * Math.min(1, impact * 6 * dt + 0.08);
      if (this.driftDir) { this.driftDir = 0; this.driftCharge = 0; }
      lat = lim * side;
    }

    // Rampas, saltos, vuelo, caídas al vacío y rescate
    if (this.falling) {
      this.vy -= 32 * dt; this.y += this.vy * dt; this.speed *= 1 - dt * 0.6;
      if (this.y < -36) {
        const si = tr.safeIdx(this.idx), p = tr.point(si);
        Object.assign(this, { x: p.x, z: p.z, rot: p.rot, idx: si, y: 7, vy: 0, air: true, falling: false, glide: false, trick: false, canTrick: false, speed: 0, rescue: 1.3, driftDir: 0, driftCharge: 0, boost: 0 });
        lat = 0; this.events.push('rescued');
      }
    } else if (!this.air) {
      const rp = tr.rampAt(this.idx, lat);
      if (rp && this.speed > 5) { this.y = rp.ramp.h * rp.t; this.onRamp = rp.ramp; }
      else if (this.onRamp) {
        const ramp = this.onRamp; this.onRamp = null;
        if (this.speed > 12) {
          this.air = true; this.glide = ramp.type === 'glider'; this.trick = false; this.canTrick = !this.glide;
          this.vy = this.glide ? 7.5 : Math.min(13, this.speed * 0.27);
          this.driftDir = 0; this.driftCharge = 0;
          this.events.push(this.glide ? 'glide' : 'jump');
        } else this.y = 0;
      } else if (tr.isVoid(this.idx, lat)) { this.air = true; this.falling = true; this.vy = 0; this.driftDir = 0; this.events.push('fall'); }
      else this.y = 0;
    } else {
      if (this.canTrick && driftPressed && !this.trick && this.spin <= 0) { this.trick = true; this.events.push('trick'); }
      this.vy = this.glide ? Math.max(-4, this.vy - 6 * dt) : this.vy - 32 * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) {
        if (tr.isVoid(this.idx, lat)) { this.falling = true; this.glide = false; this.trick = false; this.events.push('fall'); }
        else {
          this.y = 0; this.air = false;
          this.events.push(this.glide ? 'landGlide' : 'land');
          if (this.trick) { this.boost = Math.max(this.boost, 0.9); this.events.push('trickboost'); }
          this.glide = false; this.trick = false; this.canTrick = false;
        }
      }
    }

    // Choques entre karts (solo si están a la misma altura)
    for (const o of others) {
      if (o === this || Math.abs((o.y || 0) - this.y) > 1.6) continue;
      const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz);
      if (d < 3 && d > 0.001) {
        const push = (3 - d) * 0.6;
        this.x += dx / d * push; this.z += dz / d * push;
        if (this.speed > (o.speed || 0)) this.speed *= 0.93;
        if (d < 2.4 && this.wallHit <= 0) { this.events.push('bump'); this.wallHit = 0.3; }
      }
    }

    const t = tr.tangents[this.idx];
    this.offroad = !this.air && Math.abs(lat) > tr.H + 1.4;
    this.wrong = canMove && this.speed > 6 && (fx * t.x + fz * t.z) < -0.35;

    // Puntos de control y vueltas
    const cp = Math.floor(this.idx / SEG);
    if (canMove && cp === this.nextCp) {
      this.nextCp = (this.nextCp + 1) % CHECKPOINTS;
      this.passed++;
      if (this.passed > 1 && (this.passed - 1) % CHECKPOINTS === 0) {
        const done = (this.passed - 1) / CHECKPOINTS;
        if (done >= LAPS) { this.finished = true; this.events.push('finish'); }
        else this.events.push(done === LAPS - 1 ? 'lastlap' : 'lap');
      }
    }
    const lastCp = (this.nextCp - 1 + CHECKPOINTS) % CHECKPOINTS;
    this.frac = cp === lastCp ? (this.idx - lastCp * SEG) / SEG : 0;
  }
  get lapsDone() { return this.passed > 0 ? Math.floor((this.passed - 1) / CHECKPOINTS) : 0; }
}
