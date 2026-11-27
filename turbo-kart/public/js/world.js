// ============================================================
//  Escenarios: cielo, luz, terreno, pista, muros y decorado por temática
// ============================================================
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SAMPLES } from './tracks.js';
import { rnd, softTex, Weather } from './fx.js';

export const THEMES = {
  valley: { sky: { elev: 32, azim: 145, turb: 5, ray: 1.4 }, fog: [0xb9d3e6, 260, 1500], hemi: [0xdcecff, 0x3d5a24, 0.45], sun: [0xfff0db, 2.6], exposure: 0.78, road: [0x44, 0x47, 0x4c], curb: ['#d32f2f', '#f5f5f5'], bloom: 0.18 },
  desert: { sky: { elev: 8, azim: 200, turb: 10, ray: 2.8 }, fog: [0xe9c39a, 260, 1500], hemi: [0xffe2bd, 0x8a6a3a, 0.5], sun: [0xffbf75, 3.0], exposure: 0.78, road: [0x5c, 0x52, 0x4a], curb: ['#e65100', '#fff3e0'], bloom: 0.22 },
  snow: { sky: { elev: 18, azim: 120, turb: 14, ray: 0.7 }, fog: [0xdde6ee, 160, 1100], hemi: [0xeaf2ff, 0x9fb0c0, 0.75], sun: [0xffffff, 1.9], exposure: 0.72, road: [0x55, 0x5b, 0x63], curb: ['#1565c0', '#f5f5f5'], bloom: 0.2, weather: 'snow' },
  city: { night: { top: 0x04050d, bottom: 0x2a1650 }, fog: [0x150f30, 140, 1100], hemi: [0x8080ff, 0x302040, 0.85], sun: [0xb0c0ff, 1.1], exposure: 1.0, road: [0x26, 0x28, 0x2e], curb: ['#ff00aa', '#00e5ff'], bloom: 0.85, wetRoad: true, stars: true },
  volcano: { night: { top: 0x1a0503, bottom: 0x7a2008 }, fog: [0x40120a, 130, 950], hemi: [0xff7a40, 0x200805, 0.5], sun: [0xff9a60, 1.5], exposure: 0.95, road: [0x2b, 0x26, 0x26], curb: ['#ff6d00', '#1a1a1a'], bloom: 0.95, weather: 'embers' }
};

function canvasTex(renderer, w, h, draw, rx = 1, ry = 1, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const noise = (g, w, h, n, colorFn, size = [1, 3]) => { for (let i = 0; i < n; i++) { g.fillStyle = colorFn(); const s = rnd(size[0], size[1]); g.fillRect(rnd(0, w), rnd(0, h), s, s * rnd(0.6, 1.4)); } };

export function buildWorld(track, renderer, opts = {}) {
  const theme = THEMES[track.def.theme];
  const T = (w, h, d, rx, ry, srgb) => canvasTex(renderer, w, h, d, rx, ry, srgb);
  const scene = new THREE.Scene();
  const updaters = [];
  const { pts, rights, tangents, H, WALL, stepLen } = track;
  const lowEnd = !!opts.lowEnd;

  // ---------- Cielo ----------
  const sun = new THREE.Vector3();
  if (theme.sky) {
    sun.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - theme.sky.elev), THREE.MathUtils.degToRad(theme.sky.azim));
    const mk = () => { const s = new Sky(); s.scale.setScalar(6000); const u = s.material.uniforms; u.turbidity.value = theme.sky.turb; u.rayleigh.value = theme.sky.ray; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8; u.sunPosition.value.copy(sun); return s; };
    scene.add(mk());
    const pmrem = new THREE.PMREMGenerator(renderer); const env = new THREE.Scene(); env.add(mk());
    scene.environment = pmrem.fromScene(env).texture; pmrem.dispose();
  } else {
    sun.set(0.4, 0.8, 0.3).normalize();
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(theme.night.top) }, bottom: { value: new THREE.Color(theme.night.bottom) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.15,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, pow(h,0.7)),1.0); }'
    });
    const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), skyMat); scene.add(skyMesh);
    const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat.clone()));
    if (track.def.theme === 'city') { // carteles de neón en el entorno → reflejos de color en el asfalto mojado
      for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(rnd(8, 18), rnd(3, 8)), new THREE.MeshBasicMaterial({ color: [0xff00aa, 0x00e5ff, 0x8a2be2, 0xffd400][i % 4], side: THREE.DoubleSide })); const a = i / 14 * Math.PI * 2; m.position.set(Math.cos(a) * 60, rnd(5, 25), Math.sin(a) * 60); m.lookAt(0, 0, 0); envScene.add(m); }
    } else {
      const lavaGlow = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: 0xff4400, side: THREE.DoubleSide })); lavaGlow.rotation.x = Math.PI / 2; lavaGlow.position.y = -20; envScene.add(lavaGlow);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene).texture; pmrem.dispose();
    if (theme.stars) {
      const n = 1500, p = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const v = new THREE.Vector3().randomDirection(); v.y = Math.abs(v.y) * 0.9 + 0.1; v.normalize().multiplyScalar(2500); p.set([v.x, v.y, v.z], i * 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 3, color: 0xffffff, fog: false, sizeAttenuation: false, toneMapped: false })));
    }
  }
  scene.fog = new THREE.Fog(theme.fog[0], theme.fog[1], theme.fog[2]);
  renderer.toneMappingExposure = theme.exposure;

  // ---------- Luces ----------
  scene.add(new THREE.HemisphereLight(theme.hemi[0], theme.hemi[1], theme.hemi[2]));
  const sunLight = new THREE.DirectionalLight(theme.sun[0], theme.sun[1]);
  sunLight.castShadow = true;
  const sm = lowEnd ? 1024 : 2048;
  sunLight.shadow.mapSize.set(sm, sm);
  Object.assign(sunLight.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 1, far: 420 });
  sunLight.shadow.bias = -0.0004; sunLight.shadow.normalBias = 0.03;
  scene.add(sunLight, sunLight.target);

  // ---------- Terreno ----------
  const theme_ = track.def.theme;
  const groundTex = T(512, 512, (g, w, h) => {
    const cfg = {
      valley: ['#4c7a2b', () => `hsl(${rnd(80, 115)},${rnd(35, 55)}%,${rnd(20, 40)}%)`],
      desert: ['#d9a866', () => `hsl(${rnd(28, 40)},${rnd(45, 65)}%,${rnd(55, 75)}%)`],
      snow: ['#eef3f8', () => `hsl(${rnd(200, 215)},${rnd(15, 35)}%,${rnd(85, 98)}%)`],
      city: ['#1c1d22', () => `hsl(0,0%,${rnd(8, 20)}%)`],
      volcano: ['#241c1a', () => `hsl(${rnd(5, 20)},${rnd(10, 25)}%,${rnd(8, 22)}%)`]
    }[theme_];
    g.fillStyle = cfg[0]; g.fillRect(0, 0, w, h); noise(g, w, h, 16000, cfg[1]);
    if (theme_ === 'volcano') { g.strokeStyle = 'rgba(255,90,20,.35)'; g.lineWidth = 1.5; for (let i = 0; i < 25; i++) { g.beginPath(); let x = rnd(0, w), y = rnd(0, h); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rnd(-30, 30); y += rnd(-30, 30); g.lineTo(x, y); } g.stroke(); } }
    if (theme_ === 'city') { g.strokeStyle = 'rgba(255,255,255,.06)'; for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke(); } }
  }, 260, 260);
  // Terreno: zona central subdividida (con cañones donde hay vacío) + anillo exterior
  const gMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: theme_ === 'snow' ? 0.8 : 1, vertexColors: true, emissive: theme_ === 'volcano' ? 0xff3300 : 0, emissiveMap: theme_ === 'volcano' ? groundTex : null, emissiveIntensity: theme_ === 'volcano' ? 0.08 : 0 });
  const IW = 1200, IH = 1040, SEGW = lowEnd ? 160 : 240, SEGH = lowEnd ? 140 : 208;
  const inner = new THREE.PlaneGeometry(IW, IH, SEGW, SEGH); inner.rotateX(-Math.PI / 2);
  { const pa = inner.attributes.position, uvA = inner.attributes.uv, cols = new Float32Array(pa.count * 3);
    for (let v = 0; v < pa.count; v++) {
      const x = pa.getX(v), z = pa.getZ(v);
      const vd = track.isVoidXZ(x, z);
      pa.setY(v, vd ? -70 : 0);
      uvA.setXY(v, x / 13, z / 13);
      const c = vd ? 0.35 : 1; cols[v * 3] = cols[v * 3 + 1] = cols[v * 3 + 2] = c;
    }
    inner.setAttribute('color', new THREE.BufferAttribute(cols, 3)); inner.computeVertexNormals(); }
  groundTex.repeat.set(1, 1);
  const ground = new THREE.Mesh(inner, gMat); ground.receiveShadow = true; scene.add(ground);
  const outerShape = new THREE.Shape([new THREE.Vector2(-1700, -1700), new THREE.Vector2(1700, -1700), new THREE.Vector2(1700, 1700), new THREE.Vector2(-1700, 1700)]);
  outerShape.holes.push(new THREE.Path([new THREE.Vector2(-IW / 2, -IH / 2), new THREE.Vector2(-IW / 2, IH / 2), new THREE.Vector2(IW / 2, IH / 2), new THREE.Vector2(IW / 2, -IH / 2)]));
  const og = new THREE.ShapeGeometry(outerShape); og.rotateX(-Math.PI / 2);
  { const pa = og.attributes.position, uvA = og.attributes.uv, cols = new Float32Array(pa.count * 3).fill(1); for (let v = 0; v < pa.count; v++) uvA.setXY(v, pa.getX(v) / 13, pa.getZ(v) / 13); og.setAttribute('color', new THREE.BufferAttribute(cols, 3)); }
  const outer = new THREE.Mesh(og, gMat); outer.receiveShadow = true; scene.add(outer);
  // fondo del abismo
  if (track.gaps.length || track.edges.length) {
    const abyss = new THREE.Mesh(new THREE.PlaneGeometry(IW, IH), theme_ === 'volcano'
      ? new THREE.MeshBasicMaterial({ color: 0xff4a10, toneMapped: false, fog: true })
      : new THREE.MeshBasicMaterial({ color: { valley: 0x1d2a22, desert: 0x3a2412, snow: 0x14263a, city: 0x05040c }[theme_], fog: true }));
    abyss.rotation.x = -Math.PI / 2; abyss.position.y = -62; scene.add(abyss);
  }

  // ---------- Pista ----------
  let layer = 0;
  const ribbon = (off0, off1, y, mat, vScale, skip = null) => {
    const pos = [], uv = [], idx = []; let dist = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      const k = i % SAMPLES, p = pts[k], r = rights[k];
      if (i > 0) dist += stepLen;
      pos.push(p.x + r.x * off0, y, p.z + r.z * off0, p.x + r.x * off1, y, p.z + r.z * off1);
      uv.push(0, dist / vScale, 1, dist / vScale);
      if (i < SAMPLES && !(skip && skip(i))) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    layer++; mat.polygonOffset = true; mat.polygonOffsetFactor = -layer; mat.polygonOffsetUnits = -layer * 2; mat.side = THREE.DoubleSide;
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; scene.add(m); return m;
  };
  // Muro vertical continuo a ambos lados (es la colisión del entorno)
  const wallMesh = (off, h, mat, vScale, skip = null) => {
    const pos = [], uv = [], idx = []; let dist = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      const k = i % SAMPLES, p = pts[k], r = rights[k];
      if (i > 0) dist += stepLen;
      const x = p.x + r.x * off, z = p.z + r.z * off;
      pos.push(x, 0, z, x, h, z); uv.push(dist / vScale, 0, dist / vScale, 1);
      if (i < SAMPLES && !(skip && skip(i))) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    mat.side = THREE.DoubleSide;
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
  };

  const inGap = i => track.gaps.some(g => i >= g.i0 && i < g.i1);
  const noWallL = i => track.noWall(i, -1) || track.noWall(i + 1, -1), noWallR = i => track.noWall(i, 1) || track.noWall(i + 1, 1);
  const [rr, rg, rb] = theme.road;
  const roadTex = T(512, 512, (g, w, h) => {
    g.fillStyle = `rgb(${rr},${rg},${rb})`; g.fillRect(0, 0, w, h);
    noise(g, w, h, 26000, () => { const v = rnd(-22, 30); return `rgb(${rr + v | 0},${rg + v | 0},${rb + v + 3 | 0})`; }, [1, 2.5]);
    g.strokeStyle = 'rgba(15,15,18,.35)';
    for (let i = 0; i < 12; i++) { g.beginPath(); let x = rnd(0, w), y = rnd(0, h); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rnd(-25, 25); y += rnd(-25, 25); g.lineTo(x, y); } g.stroke(); }
    // marcas de neumático
    g.strokeStyle = 'rgba(10,10,10,.18)'; g.lineWidth = 6; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(rnd(100, 400), 0); g.bezierCurveTo(rnd(0, w), h / 3, rnd(0, w), h * 2 / 3, rnd(100, 400), h); g.stroke(); }
  }, 2, 1);
  const runoffCol = { valley: ['#c8b38a', 30, 42], desert: ['#b98a52', 25, 35], snow: ['#cfe3f2', 200, 210], city: ['#4a4b52', 0, 0], volcano: ['#3a2a26', 10, 20] }[theme_];
  const runoffTex = T(256, 256, (g, w, h) => { g.fillStyle = runoffCol[0]; g.fillRect(0, 0, w, h); noise(g, w, h, 9000, () => `hsl(${rnd(runoffCol[1], runoffCol[2])},${rnd(10, 35)}%,${rnd(theme_ === 'volcano' ? 10 : 40, theme_ === 'volcano' ? 25 : 80)}%)`, [1, 2]); }, 2, 1);
  const curbTex = T(16, 64, (g, w, h) => { g.fillStyle = theme.curb[0]; g.fillRect(0, 0, w, h / 2); g.fillStyle = theme.curb[1]; g.fillRect(0, h / 2, w, h / 2); });
  const dashTex = T(8, 64, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h * 0.5); });

  const runoffMat = new THREE.MeshStandardMaterial({ map: runoffTex, roughness: theme_ === 'snow' ? 0.25 : 1, metalness: theme_ === 'snow' ? 0.1 : 0 });
  ribbon(-WALL, -H - 1.6, 0.02, runoffMat, 12, noWallL);
  ribbon(H + 1.6, WALL, 0.02, runoffMat.clone(), 12, noWallR);
  ribbon(-H, H, 0.03, new THREE.MeshStandardMaterial({ map: roadTex, roughness: theme.wetRoad ? 0.28 : 0.92, metalness: theme.wetRoad ? 0.35 : 0 }), 16, inGap);
  const lineMat = () => new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
  ribbon(-H + 0.5, -H + 0.85, 0.04, lineMat(), 10, inGap); ribbon(H - 0.85, H - 0.5, 0.04, lineMat(), 10, inGap);
  ribbon(-0.18, 0.18, 0.04, new THREE.MeshStandardMaterial({ map: dashTex, transparent: true, roughness: 0.6 }), 8, inGap);
  // borde del asfalto sobre el abismo (canto de la carretera)
  for (const g of track.gaps) for (const [i, dir] of [[g.i0, 1], [g.i1, -1]]) {
    const p = track.point(i); const edge = new THREE.Mesh(new THREE.BoxGeometry(WALL * 2, 3, 1.2), new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 1 }));
    edge.position.set(p.x, -1.45, p.z); edge.rotation.y = p.rot; scene.add(edge);
  }
  const curbMat = () => new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.5, emissive: theme_ === 'city' ? 0xffffff : 0, emissiveMap: theme_ === 'city' ? curbTex : null, emissiveIntensity: theme_ === 'city' ? 0.6 : 0 });
  ribbon(-H - 1.6, -H, 0.06, curbMat(), 3, inGap); ribbon(H, H + 1.6, 0.06, curbMat(), 3, inGap);

  // Muros según temática
  const wallTex = T(256, 64, (g, w, h) => {
    if (theme_ === 'valley') { g.fillStyle = '#1b1b1b'; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 32) for (let y = 0; y < h; y += 21) { g.fillStyle = '#2b2b2b'; g.beginPath(); g.ellipse(x + 16 + (y / 21 % 2) * 16, y + 10, 15, 9, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#111'; g.beginPath(); g.ellipse(x + 16 + (y / 21 % 2) * 16, y + 10, 6, 3, 0, 0, Math.PI * 2); g.fill(); } g.fillStyle = '#e53935'; g.fillRect(0, 0, w, 6); }
    else if (theme_ === 'desert') { g.fillStyle = '#8d6e4a'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 16) { g.fillStyle = `hsl(30,35%,${rnd(30, 42)}%)`; g.fillRect(0, y + 1, w, 14); } g.fillStyle = '#5d4037'; for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 8, h); }
    else if (theme_ === 'snow') { g.fillStyle = '#f4f8fc'; g.fillRect(0, 0, w, h); noise(g, w, h, 3000, () => `hsl(210,30%,${rnd(80, 95)}%)`, [2, 6]); }
    else if (theme_ === 'city') { g.fillStyle = '#3a3d45'; g.fillRect(0, 0, w, h); g.fillStyle = '#00e5ff'; g.fillRect(0, 6, w, 8); g.fillStyle = '#ff00aa'; g.fillRect(0, h - 14, w, 6); }
    else { g.fillStyle = '#1c1514'; g.fillRect(0, 0, w, h); noise(g, w, h, 2500, () => `hsl(10,15%,${rnd(8, 22)}%)`, [3, 9]); g.strokeStyle = '#ff5a10'; g.lineWidth = 2; for (let i = 0; i < 8; i++) { g.beginPath(); let x = rnd(0, w), y = 0; g.moveTo(x, y); while (y < h) { x += rnd(-8, 8); y += rnd(6, 14); g.lineTo(x, y); } g.stroke(); } }
  }, 1, 1);
  const wallH = theme_ === 'snow' ? 1.6 : theme_ === 'city' ? 1.4 : 1.3;
  const wallMat = () => new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.8, emissive: (theme_ === 'city' || theme_ === 'volcano') ? 0xffffff : 0, emissiveMap: (theme_ === 'city' || theme_ === 'volcano') ? wallTex : null, emissiveIntensity: theme_ === 'city' ? 0.9 : theme_ === 'volcano' ? 0.5 : 0 });
  wallMesh(-WALL, wallH, wallMat(), 6, noWallL); wallMesh(WALL, wallH, wallMat(), 6, noWallR);
  // remate superior del muro
  const capMat = new THREE.MeshStandardMaterial({ color: { valley: 0xd32f2f, desert: 0x6d4c41, snow: 0xffffff, city: 0x00e5ff, volcano: 0x2a1d1a }[theme_], emissive: theme_ === 'city' ? 0x00e5ff : 0, emissiveIntensity: theme_ === 'city' ? 1.5 : 0, roughness: 0.6 });
  ribbon(-WALL - 0.5, -WALL + 0.1, wallH, capMat, 5, noWallL).castShadow = true;
  ribbon(WALL - 0.1, WALL + 0.5, wallH, capMat.clone(), 5, noWallR).castShadow = true;

  const placeOnTrack = (obj, i, lat = 0, y = 0) => { const p = track.point(i, lat); obj.position.set(p.x, y, p.z); obj.rotation.y = p.rot; scene.add(obj); return obj; };

  // Línea de salida + pórtico
  {
    const checker = T(64, 16, (g) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#fafafa'; g.fillRect(x * 4, y * 4, 4, 4); } });
    checker.magFilter = THREE.NearestFilter;
    const g = new THREE.Group();
    const line = new THREE.Mesh(new THREE.PlaneGeometry(track.W, 2.4), new THREE.MeshStandardMaterial({ map: checker, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -20, polygonOffsetUnits: -40 }));
    line.rotation.x = -Math.PI / 2; line.position.y = 0.05; line.receiveShadow = true; g.add(line);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.6, roughness: 0.4 });
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9.5, 1.2), pillarMat); p.position.set(s * (H + 2.5), 4.75, 0); p.castShadow = true; g.add(p); }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(track.W + 6.2, 2, 0.9), pillarMat); bar.position.y = 9.2; bar.castShadow = true; g.add(bar);
    const banner = T(1024, 128, (c, w, h) => { const grd = c.createLinearGradient(0, 0, w, 0); grd.addColorStop(0, '#ff3d3d'); grd.addColorStop(1, '#ff8a1f'); c.fillStyle = grd; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'italic 900 80px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(track.def.name.toUpperCase(), w / 2, h / 2 + 4); });
    for (const rot of [0, Math.PI]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(track.W + 5.8, 1.8), new THREE.MeshBasicMaterial({ map: banner, toneMapped: theme_ !== 'city' })); b.position.set(0, 9.2, rot ? 0.46 : -0.46); b.rotation.y = rot ? 0 : Math.PI; g.add(b); }
    // semáforo de salida
    const lightsG = new THREE.Group(); lightsG.position.set(0, 7.6, -0.5);
    const lightMats = [];
    for (let i = 0; i < 4; i++) { const m = new THREE.MeshBasicMaterial({ color: 0x330000, toneMapped: false }); const l = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), m); l.position.x = (i - 1.5) * 1.2; l.rotation.y = Math.PI; lightsG.add(l); lightMats.push(m); }
    g.add(lightsG);
    placeOnTrack(g, 0);
    updaters.push((dt, now, st) => {
      const n = st && st.countdownLeft != null ? Math.ceil(st.countdownLeft / 1000) : 0;
      lightMats.forEach((m, i) => m.color.setHex(st && st.state === 'countdown' ? (i < 4 - n + 1 && n <= 3 ? 0xff2020 : 0x330000) : (st && st.state === 'racing' && st.sinceGo < 1500 ? 0x20ff40 : 0x220000)));
    });
  }

  // Placas de turbo
  const boostTex = T(128, 256, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, '#ff9800'); grd.addColorStop(1, '#ff3d00'); g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff59d'; for (let k = 0; k < 3; k++) { const y = 40 + k * 70; g.beginPath(); g.moveTo(14, y + 40); g.lineTo(w / 2, y); g.lineTo(w - 14, y + 40); g.lineTo(w - 14, y + 62); g.lineTo(w / 2, y + 22); g.lineTo(14, y + 62); g.closePath(); g.fill(); }
  });
  const boostPads = [];
  for (const [f, lat] of [[0.13, 0], [0.38, -4], [0.6, 4], [0.86, 0]]) {
    const mat = new THREE.MeshStandardMaterial({ map: boostTex, emissive: 0xff6d00, emissiveMap: boostTex, emissiveIntensity: 1, polygonOffset: true, polygonOffsetFactor: -20, polygonOffsetUnits: -40 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 8), mat); m.rotation.x = -Math.PI / 2; m.position.y = 0.05;
    const g = new THREE.Group(); g.add(m); placeOnTrack(g, track.freeIdx(f), lat);
    boostPads.push({ x: g.position.x, z: g.position.z, mat });
  }
  updaters.push((dt, now) => { for (const b of boostPads) b.mat.emissiveIntensity = 0.7 + Math.sin(now * 0.008) * 0.4; });

  // ---------- Cajas de objetos: cubo arcoíris con "?" flotante, halo y rotura en pedazos ----------
  const qTex = T(128, 128, (g, w, h) => { g.font = '900 104px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,.35)'; g.strokeText('?', w / 2, h / 2 + 6); g.fillStyle = '#fff'; g.fillText('?', w / 2, h / 2 + 6); });
  const edgeTex = T(128, 128, (g, w, h) => { const grd = g.createLinearGradient(0, 0, w, h); grd.addColorStop(0, 'rgba(255,255,255,.95)'); grd.addColorStop(0.5, 'rgba(255,255,255,.25)'); grd.addColorStop(1, 'rgba(255,255,255,.9)'); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 0, w, h); g.strokeStyle = grd; g.lineWidth = 14; g.strokeRect(7, 7, w - 14, h - 14); });
  const boxGeo = new THREE.BoxGeometry(1.9, 1.9, 1.9);
  const itemBoxes = [];
  for (const f of [0.2, 0.5, 0.78]) {
    const i = track.freeIdx(f);
    for (let k = -2; k <= 2; k++) {
      const p = track.point(i, k * 3.4);
      const grp = new THREE.Group(); grp.position.set(p.x, 1.5, p.z);
      const mat = new THREE.MeshPhysicalMaterial({ map: edgeTex, color: 0xffffff, emissive: 0xff66cc, emissiveIntensity: 0.55, transparent: true, opacity: 0.75, roughness: 0.1, metalness: 0.1, clearcoat: 1, iridescence: 1, depthWrite: false });
      const cube = new THREE.Mesh(boxGeo, mat); cube.castShadow = true;
      const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: qTex, depthWrite: false })); q.scale.setScalar(1.25);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.setScalar(4.2);
      grp.add(halo, cube, q); scene.add(grp);
      itemBoxes.push({ x: p.x, z: p.z, mesh: grp, cube, mat, respawn: 0, phase: Math.random() * 6 });
    }
  }
  // fragmentos al romperse
  const shardGeo = new THREE.TetrahedronGeometry(0.32);
  const shards = Array.from({ length: 90 }, () => { const m = new THREE.Mesh(shardGeo, new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 0.6, transparent: true })); m.visible = false; scene.add(m); return { m, v: new THREE.Vector3(), life: 0 }; });
  let shardI = 0;
  const breakBox = (b) => {
    b.respawn = 3; b.mesh.visible = false;
    for (let k = 0; k < 12; k++) {
      const s = shards[shardI = (shardI + 1) % shards.length];
      s.m.visible = true; s.m.position.set(b.x, 1.5, b.z); s.life = 0.9;
      s.v.set(rnd(-1, 1), rnd(0.4, 1.4), rnd(-1, 1)).normalize().multiplyScalar(rnd(6, 13));
      const c = new THREE.Color().setHSL(Math.random(), 0.9, 0.6); s.m.material.color.copy(c); s.m.material.emissive.copy(c); s.m.material.opacity = 1;
    }
  };
  updaters.push((dt, now) => {
    const hue = (now * 0.00015) % 1;
    itemBoxes.forEach((b, n) => {
      if (b.respawn > 0) { b.respawn -= dt; if (b.respawn <= 0) { b.mesh.visible = true; b.mesh.scale.setScalar(0.01); } }
      if (b.mesh.visible) {
        const s = Math.min(1, b.mesh.scale.x + dt * 2.5); b.mesh.scale.setScalar(s < 1 ? s * (1 + Math.sin(s * Math.PI) * 0.3) : 1);
        b.cube.rotation.y += dt * 1.4; b.cube.rotation.x = Math.sin(now * 0.001 + b.phase) * 0.5;
        b.mesh.position.y = 1.5 + Math.sin(now * 0.003 + b.phase) * 0.25;
        b.mat.emissive.setHSL((hue + n * 0.07) % 1, 1, 0.5);
      }
    });
    for (const s of shards) { if (s.life <= 0) continue; s.life -= dt; s.v.y -= 22 * dt; s.m.position.addScaledVector(s.v, dt); if (s.m.position.y < 0.1) { s.m.position.y = 0.1; s.v.y *= -0.4; s.v.x *= 0.7; s.v.z *= 0.7; } s.m.rotation.x += dt * 9; s.m.rotation.y += dt * 7; s.m.material.opacity = Math.min(1, s.life * 2); if (s.life <= 0) s.m.visible = false; }
  });

  // ---------- Rampas (salto con truco y ala delta) + aros de turbo en el aire ----------
  const rampTex = (glider) => T(256, 256, (g, w, h) => {
    g.fillStyle = glider ? '#0d47a1' : '#212121'; g.fillRect(0, 0, w, h);
    g.fillStyle = glider ? '#4fc3ff' : '#ffc107';
    for (let k = 0; k < 4; k++) { const y = 20 + k * 60; g.beginPath(); g.moveTo(20, y + 50); g.lineTo(w / 2, y); g.lineTo(w - 20, y + 50); g.lineTo(w - 20, y + 70); g.lineTo(w / 2, y + 22); g.lineTo(20, y + 70); g.closePath(); g.fill(); }
    if (!glider) { g.fillStyle = '#ffc107'; for (let x = -h; x < w; x += 40) { g.save(); g.beginPath(); g.rect(0, 0, 14, h); g.clip(); g.restore(); } g.fillRect(0, 0, 10, h); g.fillRect(w - 10, 0, 10, h); }
  }, 1, 1);
  const rings = [];
  for (const r of track.ramps) {
    const glider = r.type === 'glider', half = r.half - 0.2;
    const pos = [], uv = [], idx = [], n = r.i1 - r.i0;
    for (let k = 0; k <= n; k++) {
      const i = r.i0 + k, p = pts[i], rr = rights[i], y = r.h * k / n + 0.05;
      pos.push(p.x - rr.x * half, y, p.z - rr.z * half, p.x + rr.x * half, y, p.z + rr.z * half, p.x - rr.x * half, 0, p.z - rr.z * half, p.x + rr.x * half, 0, p.z + rr.z * half);
      uv.push(0, k / n, 1, k / n, 0, k / n, 1, k / n);
      if (k < n) { const a = k * 4, b = a + 4; idx.push(a, a + 1, b, a + 1, b + 1, b, a + 2, a, b + 2, a, b, b + 2, a + 1, a + 3, b + 1, a + 3, b + 3, b + 1); }
    }
    const e = n * 4; idx.push(e, e + 2, e + 1, e + 1, e + 2, e + 3); // cara trasera vertical
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const tex = rampTex(glider);
    const ramp = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, emissive: glider ? 0x2a7fff : 0x664400, emissiveMap: tex, emissiveIntensity: glider ? 0.9 : 0.4, roughness: 0.5, side: THREE.DoubleSide }));
    ramp.castShadow = true; ramp.receiveShadow = true; scene.add(ramp);
    if (glider) {
      // trayectoria aproximada del vuelo → 3 aros que dan turbo al atravesarlos
      const sp = 46;
      for (const tt of [0.9, 1.9, 2.9]) {
        let y = r.h, vy = 7.5, d = 0; for (let t = 0; t < tt; t += 0.02) { vy = Math.max(-4, vy - 6 * 0.02); y += vy * 0.02; d += sp * 0.02; }
        const i = r.i1 + Math.round(d / stepLen), p = track.point(i);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.32, 10, 40), new THREE.MeshStandardMaterial({ color: 0x66e0ff, emissive: 0x33bbff, emissiveIntensity: 1.6, metalness: 0.4, roughness: 0.2 }));
        ring.position.set(p.x, y + 1.2, p.z); ring.rotation.y = p.rot; scene.add(ring);
        rings.push({ x: p.x, y: y + 1.2, z: p.z, mesh: ring });
      }
    }
  }
  updaters.push((dt, now) => { for (const r of rings) { r.mesh.rotation.z += dt * 1.5; r.mesh.material.emissiveIntensity = 1.2 + Math.sin(now * 0.008) * 0.5; } });

  // ---------- Decorado ----------
  const free = (min = WALL + 6) => { for (let t = 0; t < 60; t++) { const x = rnd(-500, 500), z = rnd(-440, 440); if (track.dist(x, z) > min && !nearVoid(x, z)) return [x, z]; } return null; };
  const nearVoid = (x, z) => track.isVoidXZ(x, z) || track.isVoidXZ(x + 8, z) || track.isVoidXZ(x - 8, z) || track.isVoidXZ(x, z + 8) || track.isVoidXZ(x, z - 8);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const scatter = (geo, mat, count, { min, scale = [1, 1], color, yScale = [1, 1], tilt = 0, y = 0, shadow = true } = {}) => {
    const inst = new THREE.InstancedMesh(geo, mat, count); let n = 0;
    for (let k = 0; k < count; k++) {
      const p = free(min); if (!p) continue;
      const s = rnd(scale[0], scale[1]);
      q.setFromEuler(new THREE.Euler(rnd(-tilt, tilt), rnd(0, Math.PI * 2), rnd(-tilt, tilt))); sc.set(s, s * rnd(yScale[0], yScale[1]), s); v.set(p[0], y, p[1]);
      m4.compose(v, q, sc); inst.setMatrixAt(n, m4); if (color) inst.setColorAt(n, color(col)); n++;
    }
    inst.count = n; inst.castShadow = shadow; inst.receiveShadow = true; scene.add(inst); return inst;
  };
  const ring = (count, r0, r1, make) => { for (let i = 0; i < count; i++) { const a = (i / count) * Math.PI * 2 + rnd(-0.05, 0.05), r = rnd(r0, r1); make(Math.cos(a) * r, Math.sin(a) * r, i); } };
  const N = lowEnd ? 0.6 : 1;
  const mountains = (color, snowCap, count = 34, r0 = 750, r1 = 1050) => {
    const mMat = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true });
    const capMat2 = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.8, flatShading: true });
    ring(count, r0, r1, (x, z) => {
      const h = rnd(120, 320), w = rnd(160, 280);
      const m = new THREE.Mesh(new THREE.ConeGeometry(w, h, 7), mMat); m.position.set(x, h / 2 - 2, z); m.rotation.y = rnd(0, 3); scene.add(m);
      if (snowCap && h > 200) { const c = new THREE.Mesh(new THREE.ConeGeometry(w * 0.3, h * 0.3, 7), capMat2); c.position.set(x, h * 0.85 - 1.5, z); c.rotation.y = m.rotation.y; scene.add(c); }
    });
  };
  const grandstand = (i, side, roofColor) => {
    const g = new THREE.Group();
    const concrete = new THREE.MeshStandardMaterial({ color: 0xb9bcc2, roughness: 0.9 });
    for (let s = 0; s < 6; s++) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9 * (s + 1), 56), concrete); b.position.set(s * 1.6, 0.45 * (s + 1), 0); b.castShadow = b.receiveShadow = true; g.add(b); }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(11, 0.3, 58), new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.5 })); roof.position.set(4, 9.5, 0); roof.castShadow = true; g.add(roof);
    for (const z of [-27, 0, 27]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 9.5), concrete); c.position.set(8.8, 4.75, z); g.add(c); }
    const crowd = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.28, 0.5, 3, 6), new THREE.MeshStandardMaterial({ roughness: 0.8 }), 6 * 42); let n = 0;
    for (let s = 0; s < 6; s++) for (let k = 0; k < 42; k++) { if (Math.random() < 0.18) continue; m4.makeTranslation(s * 1.6 + rnd(-0.2, 0.2), 0.9 * (s + 1) + 0.45, -27 + k * 1.31); crowd.setMatrixAt(n, m4); crowd.setColorAt(n++, col.setHSL(Math.random(), 0.6, 0.5)); }
    crowd.count = n; crowd.castShadow = true; g.add(crowd);
    const holder = new THREE.Group(); holder.add(g); g.rotation.y = Math.PI / 2;
    const p = track.point(i, side * (WALL + 3)); holder.position.set(p.x, 0, p.z);
    const c = track.point(i); holder.lookAt(c.x, 0, c.z); scene.add(holder);
    // las gradas nunca se ponen encima de otro tramo de pista
    if (track.dist(p.x, p.z) < WALL + 2 || nearVoid(p.x, p.z) || nearVoid(p.x + 20, p.z) || nearVoid(p.x - 20, p.z) || nearVoid(p.x, p.z + 20) || nearVoid(p.x, p.z - 20)) scene.remove(holder);
  };

  if (theme_ === 'valley') {
    const trunk = new THREE.CylinderGeometry(0.25, 0.42, 2.6, 6).translate(0, 1.3, 0);
    const pine = mergeGeometries([new THREE.ConeGeometry(2.1, 5, 8).translate(0, 4.6, 0), new THREE.ConeGeometry(1.55, 3.8, 8).translate(0, 6.8, 0)]);
    const round = new THREE.IcosahedronGeometry(2.4, 1).translate(0, 4.6, 0);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
    scatter(mergeGeometries([trunk, pine]), leafMat, 260 * N, { scale: [0.8, 1.6], yScale: [0.9, 1.25], color: c => c.setHSL(rnd(0.28, 0.36), rnd(0.45, 0.6), rnd(0.18, 0.28)) });
    scatter(mergeGeometries([trunk.clone().toNonIndexed(), round]), leafMat.clone(), 180 * N, { scale: [0.8, 1.5], color: c => c.setHSL(rnd(0.2, 0.3), rnd(0.45, 0.65), rnd(0.25, 0.38)) });
    scatter(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x8a8d91, roughness: 1, flatShading: true }), 90, { scale: [0.6, 2.4], yScale: [0.5, 0.8], tilt: 1 });
    scatter(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), 300 * N, { min: WALL + 3, scale: [0.2, 0.35], color: c => c.setHSL(Math.random(), 0.8, 0.65), shadow: false }); // flores
    mountains(0x5f7a66, true);
    grandstand(40, 1, 0xd84315); grandstand(SAMPLES - 60, -1, 0x1565c0);
  }
  if (theme_ === 'desert') {
    const cMat = new THREE.MeshStandardMaterial({ color: 0x3f7d3a, roughness: 0.8 });
    const arm = (s) => mergeGeometries([new THREE.CapsuleGeometry(0.32, 1.1, 4, 8).rotateZ(Math.PI / 2).translate(s * 0.9, 2.4, 0), new THREE.CapsuleGeometry(0.3, 1.2, 4, 8).translate(s * 1.5, 3.1, 0)]);
    const cactus = mergeGeometries([new THREE.CapsuleGeometry(0.45, 4.2, 4, 10).translate(0, 2.5, 0), arm(1), arm(-1).translate(0, 0.7, 0)]);
    scatter(cactus, cMat, 160 * N, { scale: [0.7, 1.4] });
    scatter(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xdcae6c, roughness: 1 }), 60, { min: WALL + 25, scale: [10, 30], yScale: [0.15, 0.3], shadow: false }); // dunas
    scatter(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xb5754a, roughness: 1, flatShading: true }), 90, { scale: [0.8, 3], yScale: [0.4, 0.8], tilt: 1 });
    // mesetas de roca rojiza
    const mesaMat = new THREE.MeshStandardMaterial({ color: 0xb4602f, roughness: 1, flatShading: true });
    ring(26, 600, 950, (x, z) => { const h = rnd(60, 160), r = rnd(50, 120); const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.75, r, h, 9), mesaMat); m.position.set(x, h / 2, z); scene.add(m); });
    // pirámides lejanas
    const pyrMat = new THREE.MeshStandardMaterial({ color: 0xe0b878, roughness: 1, flatShading: true });
    [[-560, -380, 140], [-420, -480, 90], [520, 420, 120]].forEach(([x, z, h]) => { const p = new THREE.Mesh(new THREE.ConeGeometry(h * 1.1, h, 4), pyrMat); p.position.set(x, h / 2, z); p.rotation.y = Math.PI / 4; p.castShadow = true; scene.add(p); });
    // palmeras en oasis
    const palm = mergeGeometries([new THREE.CylinderGeometry(0.25, 0.35, 7, 6).translate(0, 3.5, 0), ...[0, 1, 2, 3, 4, 5].map(i => new THREE.ConeGeometry(0.6, 4, 4).rotateX(Math.PI / 2.4).translate(0, 7, 1.6).rotateY(i * Math.PI / 3))]);
    scatter(palm, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), 40, { scale: [0.9, 1.3], color: c => c.setHSL(0.25, 0.5, 0.3) });
    grandstand(40, 1, 0xff8f00);
  }
  if (theme_ === 'snow') {
    const trunk = new THREE.CylinderGeometry(0.25, 0.4, 2.4, 6).translate(0, 1.2, 0);
    const pine = mergeGeometries([new THREE.ConeGeometry(2.2, 5, 8).translate(0, 4.4, 0), new THREE.ConeGeometry(1.6, 3.8, 8).translate(0, 6.6, 0)]);
    const snowTop = mergeGeometries([new THREE.ConeGeometry(1.5, 1.6, 8).translate(0, 5.8, 0), new THREE.ConeGeometry(1.0, 1.5, 8).translate(0, 7.9, 0)]);
    const pines = scatter(mergeGeometries([trunk, pine]), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), 320 * N, { scale: [0.8, 1.7], color: c => c.setHSL(rnd(0.38, 0.45), 0.4, rnd(0.14, 0.22)) });
    const caps = new THREE.InstancedMesh(snowTop, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, flatShading: true }), pines.count);
    for (let i = 0; i < pines.count; i++) { pines.getMatrixAt(i, m4); caps.setMatrixAt(i, m4); } caps.count = pines.count; caps.castShadow = true; scene.add(caps);
    scatter(new THREE.OctahedronGeometry(1, 0), new THREE.MeshPhysicalMaterial({ color: 0xbfe9ff, roughness: 0.05, transmission: 0.6, thickness: 1, transparent: true, opacity: 0.85 }), 50, { scale: [1, 3], yScale: [1.5, 2.6], tilt: 0.4, y: 1 }); // cristales de hielo
    // muñecos de nieve
    const snowman = mergeGeometries([new THREE.SphereGeometry(1.1, 12, 10).translate(0, 1, 0), new THREE.SphereGeometry(0.8, 12, 10).translate(0, 2.5, 0), new THREE.SphereGeometry(0.55, 12, 10).translate(0, 3.6, 0)]);
    scatter(snowman, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), 14, { min: WALL + 4, scale: [1, 1.2] });
    // lago helado
    const lake = free(WALL + 60); if (lake) { const l = new THREE.Mesh(new THREE.CircleGeometry(45, 40), new THREE.MeshStandardMaterial({ color: 0x9fd3f0, roughness: 0.05, metalness: 0.6 })); l.rotation.x = -Math.PI / 2; l.position.set(lake[0], 0.04, lake[1]); l.receiveShadow = true; scene.add(l); }
    mountains(0xc9d6e2, true, 36, 650, 1000);
    grandstand(40, 1, 0x1565c0);
  }
  if (theme_ === 'city') {
    // edificios con ventanas iluminadas
    const winTex = (hue) => T(128, 256, (g, w, h) => {
      g.fillStyle = '#0d0f17'; g.fillRect(0, 0, w, h);
      for (let y = 6; y < h; y += 14) for (let x = 6; x < w; x += 14) { if (Math.random() < 0.45) { g.fillStyle = Math.random() < 0.15 ? `hsl(${hue},90%,65%)` : `hsl(${rnd(35, 50)},${rnd(40, 90)}%,${rnd(55, 80)}%)`; g.fillRect(x, y, 8, 9); } }
    }, 1, 1);
    const mats = [200, 300, 180, 40].map(h => { const t = winTex(h); return new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1.1, roughness: 0.6, metalness: 0.3 }); });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x15171f, roughness: 0.8 });
    // edificios fusionados en 4 mallas (una por tipo de fachada) → muchas menos llamadas de dibujado
    const groups = [[], [], [], []], roofs = [], signs = [];
    let placed = 0;
    for (let t = 0; t < 2500 && placed < 220 * N; t++) {
      const x = rnd(-560, 560), z = rnd(-480, 480), w = rnd(14, 34), d = rnd(14, 34);
      if (track.dist(x, z) < WALL + Math.max(w, d) * 0.75 + 4 || nearVoid(x, z)) continue;
      const hgt = rnd(20, 110) * (Math.hypot(x, z) > 380 ? 1.5 : 1);
      const g = new THREE.BoxGeometry(w, hgt, d).toNonIndexed();
      // UV por metros para que las ventanas no se estiren
      const uvA = g.attributes.uv, pa = g.attributes.position;
      for (let v = 0; v < uvA.count; v++) { const face = Math.floor(v / 6); const horiz = (face === 0 || face === 1) ? d : w; uvA.setXY(v, uvA.getX(v) * Math.round(horiz / 10), uvA.getY(v) * Math.round(hgt / 18)); }
      g.translate(x, hgt / 2, z);
      groups[placed % 4].push(g); placed++;
      if (Math.random() < 0.3) { const n = new THREE.BoxGeometry(w * 0.9, 0.6, 0.6).translate(x, hgt + 0.3, z + d / 2); signs.push([n, placed % 4]); }
    }
    groups.forEach((gs, k) => { if (!gs.length) return; const m = new THREE.Mesh(mergeGeometries(gs), mats[k]); m.castShadow = true; m.receiveShadow = true; scene.add(m); });
    [0xff00aa, 0x00e5ff, 0xffd400, 0x8a2be2].forEach((c, k) => { const gs = signs.filter(s => s[1] === k).map(s => s[0]); if (gs.length) scene.add(new THREE.Mesh(mergeGeometries(gs), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }))); });
    // farolas a lo largo de la pista
    const poleGeo = mergeGeometries([new THREE.CylinderGeometry(0.15, 0.2, 9, 6).translate(0, 4.5, 0), new THREE.BoxGeometry(0.3, 0.3, 3).translate(0, 9, 1.4)]);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x333842, metalness: 0.7, roughness: 0.4 }), 200);
    const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.15, 1.4), new THREE.MeshBasicMaterial({ color: 0xffe7b0, toneMapped: false }), 200);
    let n = 0;
    for (let i = 0; i < SAMPLES && n < 200; i += 20) for (const s of [-1, 1]) {
      const p = track.point(i + (s > 0 ? 10 : 0), s * (WALL + 1.2)); if (track.noWall(i + (s > 0 ? 10 : 0), s)) continue;
      q.setFromAxisAngle(up, p.rot + (s > 0 ? -Math.PI / 2 : Math.PI / 2)); v.set(p.x, 0, p.z); sc.set(1, 1, 1); m4.compose(v, q, sc);
      poles.setMatrixAt(n, m4); const m2 = m4.clone().multiply(new THREE.Matrix4().makeTranslation(0, 8.85, 2.2)); lamps.setMatrixAt(n++, m2);
    }
    poles.count = lamps.count = n; poles.castShadow = true; scene.add(poles, lamps);
    // carteles de neón
    const signTex = (txt, c1) => T(512, 128, (g, w, h) => { g.fillStyle = '#05050a'; g.fillRect(0, 0, w, h); g.shadowColor = c1; g.shadowBlur = 25; g.fillStyle = c1; g.font = 'italic 900 78px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, w / 2, h / 2); g.strokeStyle = c1; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12); });
    [['TURBO', '#ff00aa'], ['NITRO', '#00e5ff'], ['UAB 2026', '#ffd400'], ['NEÓN', '#8a2be2']].forEach(([t, c], k) => {
      for (let rep = 0; rep < 2; rep++) {
        const i = Math.floor(((k * 2 + rep) / 8 + 0.06) * SAMPLES), s = (k + rep) % 2 ? 1 : -1;
        const p = track.point(i, s * (WALL + 4)); if (nearVoid(p.x, p.z)) continue;
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5), new THREE.MeshBasicMaterial({ map: signTex(t, c), toneMapped: false, side: THREE.DoubleSide }));
        sign.position.set(p.x, 7, p.z); const c2 = track.point(i); sign.lookAt(c2.x, 7, c2.z); scene.add(sign);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 0.4), new THREE.MeshStandardMaterial({ color: 0x222 })); post.position.set(p.x, 3.5, p.z); scene.add(post);
      }
    });
  }
  if (theme_ === 'volcano') {
    // volcán central con cráter incandescente y columna de humo
    let vx = 0, vz = 0, bestD = 0;
    for (let x = -200; x <= 200; x += 10) for (let z = -200; z <= 200; z += 10) { const d = track.dist(x, z); if (d > bestD) { bestD = d; vx = x; vz = z; } }
    const vs = Math.min(1, (bestD - WALL - 8) / 95);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(22 * vs, 95 * vs, 120, 16, 4, true), new THREE.MeshStandardMaterial({ color: 0x2a201d, roughness: 1, flatShading: true }));
    cone.position.set(vx, 60, vz); cone.castShadow = true; scene.add(cone);
    const crater = new THREE.Mesh(new THREE.CircleGeometry(22 * vs, 24), new THREE.MeshBasicMaterial({ color: 0xff5a10, toneMapped: false })); crater.rotation.x = -Math.PI / 2; crater.position.set(vx, 118, vz); scene.add(crater);
    const glow = new THREE.PointLight(0xff5a20, 4000, 260, 1.6); glow.position.set(vx, 135, vz); scene.add(glow);
    const plume = []; for (let i = 0; i < 26; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0x3a3330, transparent: true, opacity: 0.5, depthWrite: false })); s.userData.t = i / 26; scene.add(s); plume.push(s); }
    updaters.push((dt) => { for (const s of plume) { s.userData.t = (s.userData.t + dt * 0.03) % 1; const t = s.userData.t; s.position.set(vx + t * 60, 125 + t * 260, vz + Math.sin(t * 6) * 15); s.scale.setScalar(30 + t * 120); s.material.opacity = 0.55 * (1 - t); } });
    // ríos y charcas de lava animados
    const lavaTex = T(256, 256, (g, w, h) => { g.fillStyle = '#ff3d00'; g.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { g.fillStyle = `hsla(${rnd(10, 45)},100%,${rnd(45, 65)}%,.8)`; g.beginPath(); g.arc(rnd(0, w), rnd(0, h), rnd(6, 26), 0, Math.PI * 2); g.fill(); } for (let i = 0; i < 90; i++) { g.fillStyle = 'rgba(40,10,5,.55)'; g.beginPath(); g.ellipse(rnd(0, w), rnd(0, h), rnd(6, 20), rnd(3, 9), rnd(0, 3), 0, Math.PI * 2); g.fill(); } }, 3, 3);
    const lavaMat = new THREE.MeshBasicMaterial({ map: lavaTex, toneMapped: false, color: 0xffffff });
    for (let k = 0; k < 22; k++) { const p = free(WALL + 22); if (!p) continue; const r = rnd(10, 30); const l = new THREE.Mesh(new THREE.CircleGeometry(r, 24), lavaMat); l.rotation.x = -Math.PI / 2; l.position.set(p[0], 0.06, p[1]); l.scale.y = rnd(0.5, 1); scene.add(l); }
    updaters.push((dt, now) => { lavaTex.offset.set(now * 0.00002, now * 0.00004); });
    scatter(new THREE.CylinderGeometry(1, 1.2, 1, 6), new THREE.MeshStandardMaterial({ color: 0x1d1a1a, roughness: 0.9, flatShading: true }), 120 * N, { scale: [1.2, 3.2], yScale: [3, 9], y: 0 }); // columnas de basalto
    scatter(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x2f2624, roughness: 1, flatShading: true }), 140, { scale: [0.8, 4], yScale: [0.5, 0.9], tilt: 1 });
    // árboles calcinados
    const dead = mergeGeometries([new THREE.CylinderGeometry(0.2, 0.35, 5, 5).translate(0, 2.5, 0), new THREE.CylinderGeometry(0.08, 0.14, 2.4, 4).rotateZ(0.9).translate(0.8, 3.6, 0), new THREE.CylinderGeometry(0.08, 0.14, 2, 4).rotateZ(-0.8).translate(-0.7, 3, 0)]);
    scatter(dead, new THREE.MeshStandardMaterial({ color: 0x120d0c, roughness: 1 }), 90 * N, { scale: [0.9, 1.6] });
    mountains(0x2a1d1a, false, 30, 700, 1000);
  }

  const weather = theme.weather && !lowEnd ? new Weather(scene, theme.weather, theme.weather === 'snow' ? 1800 : 900) : null;

  return {
    scene, sun, sunLight, theme, boostPads, itemBoxes, rings, breakBox,
    update(dt, now, focus, st) {
      for (const u of updaters) u(dt, now, st);
      sunLight.position.set(focus.x + sun.x * 160, Math.max(40, sun.y * 160), focus.z + sun.z * 160);
      sunLight.target.position.set(focus.x, 0, focus.z);
      if (weather) weather.update(dt, focus.x, focus.z, now);
    },
    dispose() {
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(mm => { if (mm.map) mm.map.dispose(); mm.dispose(); }); });
      if (scene.environment) scene.environment.dispose();
    }
  };
}
