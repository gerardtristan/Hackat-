// Interfície de la pantalla del projector (sala, HUD de cursa, minimapa, resultats).
// screen.js crida aquestes funcions; els clics tornen per callbacks.
import { TRACKS } from '../js/tracks.js';
import { MODELS, CHARACTERS } from '../js/kart.js';
import { ITEMS } from '../js/items.js';

const $ = id => document.getElementById(id);
let cb = {};
let mm = null, trackPath = null;          // minimapa: projecció i traçat
const mctx = () => $('hud-map').getContext('2d');

// Crea un element amb classe i text (sempre textContent: noms d'usuari)
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const show = (id, on) => $(id).classList.toggle('hidden', !on);
// Rutes relatives: funciona a /screen i a /kart/screen (dóna /kart/play)
const joinUrl = code => new URL('play?code=' + code, location.href).href;
const qrSrc = code => 'qr.svg?text=' + encodeURIComponent(joinUrl(code));
const playHost = () => { const u = new URL('play', location.href); return u.host + u.pathname; };
const helpText = () => `Escaneja el QR o entra a ${playHost()} i escriu el codi`;
const fmtTime = ms => {
  if (ms == null) return '—';
  const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, x = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(x).padStart(3, '0')}`;
};

export function initUI(callbacks) {
  cb = callbacks || {};
  $('lb-start').onclick = () => cb.onStart && cb.onStart();
  $('rs-back').onclick = () => cb.onBackToLobby && cb.onBackToLobby();
  $('lb-help').textContent = $('rs-help').textContent = helpText();
}

export function setStatus(text) {
  $('status').textContent = text || '';
  show('status', !!text);
}

export function showLobby(m) {
  show('race', false); show('results', false); show('corner', false); show('lobby', true);
  setCountdown(null);
  if ($('lb-code').textContent !== m.code) { $('lb-code').textContent = m.code; $('lb-qr').src = qrSrc(m.code); }

  const players = m.players || [];
  $('lb-count').textContent = `${players.length}/10`;
  $('lb-players').replaceChildren(...players.map(p => {
    const li = el('li');
    li.style.setProperty('--c', p.color);
    li.append(el('span', 'bar'), el('b', 'nm', p.name),
      el('span', 'tag', `${(MODELS[p.model] || MODELS[0]).name} · ${(CHARACTERS[p.char] || CHARACTERS[0]).name}`));
    return li;
  }));
  if (!players.length) $('lb-players').append(el('li', 'empty', 'Esperant pilots…'));

  $('lb-tracks').replaceChildren(...TRACKS.map((t, i) => {
    const b = el('button', 'track' + (i === m.track ? ' sel' : ''));
    b.append(el('b', null, t.name), el('small', null, t.desc));
    b.onclick = () => cb.onSetTrack && cb.onSetTrack(i);
    return b;
  }));

  const ok = players.length >= 2;
  $('lb-start').disabled = !ok;
  $('lb-wait').textContent = ok ? '' : 'Calen almenys 2 pilots';
}

export function showRace(code, track) {
  show('lobby', false); show('results', false); show('race', true);
  $('corner').textContent = `Sala ${code} · ${playHost()}`;
  show('corner', true);
  // Mateixa projecció que buildMinimap() del joc (x invertida), escalada a 400 px
  const b = track.bounds, sc = 370 / Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
  const ox = 15 + (370 - (b.maxX - b.minX) * sc) / 2, oz = 15 + (370 - (b.maxZ - b.minZ) * sc) / 2;
  mm = (x, z) => [ox + (b.maxX - x) * sc, oz + (z - b.minZ) * sc];
  trackPath = new Path2D();
  track.pts.forEach((p, i) => { const [a, c] = mm(p.x, p.z); i ? trackPath.lineTo(a, c) : trackPath.moveTo(a, c); });
  trackPath.closePath();
  $('hud-rank').replaceChildren();
  drawMinimap([]);
}

export function setCountdown(text) {
  const c = $('countdown');
  if (text && c.textContent !== text) { c.textContent = text; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
  show('countdown', !!text);
}

export function updateHud(rows) {
  $('hud-rank').replaceChildren(...rows.map((r, i) => {
    const li = el('li');
    li.style.setProperty('--c', r.color);
    const it = ITEMS[r.held];
    li.append(el('span', 'n', i + 1), el('span', 'bar'), el('b', 'nm', r.name),
      el('span', 'lap', r.finished ? '🏁' : `Volta ${r.lap}/3`), el('span', 'it', it ? it.icon : ''));
    li.onclick = () => cb.onFollow && cb.onFollow(r.id);
    return li;
  }));
}

export function drawMinimap(dots) {
  if (!trackPath) return;
  const g = mctx();
  g.clearRect(0, 0, 400, 400); g.lineJoin = 'round';
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 20; g.stroke(trackPath);
  g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 9; g.stroke(trackPath);
  for (const d of dots) {
    const [a, c] = mm(d.x, d.z);
    g.fillStyle = d.color; g.beginPath(); g.arc(a, c, 11, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#000'; g.lineWidth = 3; g.stroke();
  }
}

export function setCameraLabel(text) { $('hud-cam').textContent = text || ''; }

export function notify(text) {
  const d = el('div', 'notice', text);
  $('notices').append(d);
  while ($('notices').children.length > 4) $('notices').firstChild.remove();
  setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 500); }, 4000);
}

export function showResults(ranking, code) {
  show('race', false); show('lobby', false); show('results', true);
  setCountdown(null);
  $('corner').textContent = `Sala ${code} · ${playHost()}`;
  show('corner', true);
  $('rs-qr').src = qrSrc(code);
  const medals = ['🥇', '🥈', '🥉'];
  // Podi en ordre visual 2-1-3
  const podium = [1, 0, 2].filter(i => ranking[i]).map(i => {
    const r = ranking[i], d = el('div', 'step s' + (i + 1));
    d.style.setProperty('--c', r.color);
    d.append(el('div', 'medal', medals[i]), el('b', 'nm', r.name),
      el('div', 'time', r.time == null ? 'No ha acabat' : fmtTime(r.time)), el('div', 'block', i + 1));
    return d;
  });
  $('rs-podium').replaceChildren(...podium);
  $('rs-rest').replaceChildren(...ranking.slice(3).map((r, k) => {
    const li = el('li');
    li.style.setProperty('--c', r.color);
    li.append(el('span', 'n', k + 4), el('span', 'bar'), el('b', 'nm', r.name), el('span', 'time', fmtTime(r.time)));
    return li;
  }));
}
