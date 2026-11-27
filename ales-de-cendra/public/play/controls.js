// Ales de Cendra · controls de la cabina: giroscopi, joystick invisible, FOC, EXTINTOR, RECENTRAR, mode i teclat
// Sentit: joystick (o fletxa) amunt = morro amunt; dreta = gira a la dreta. Giroscopi com una palanca:
// inclinar a la dreta = gira a la dreta; allunyar la part de dalt del mòbil = morro avall.
window.ACControls = (function () {
  var DEAD = 0.15; // zona morta del joystick
  var input = { yaw: 0, pitch: 0, fire: false, ext: false };
  var sent = { yaw: 0, pitch: 0, fire: false, ext: false };
  var joyAx = { yaw: 0, pitch: 0 }; // joystick o teclat; amb giroscopi actiu s'hi suma per afinar
  var extLatch = false; // un toc ràpid d'EXTINTOR no es perd encara que l'enviament hagi d'esperar
  var emit = function () {}, active = false, lastSend = 0, timer = null;
  var joy = { id: null, x0: 0, y0: 0 }, fireId = null, keys = {};
  var api = { input: input, gyro: null, mode: 'joy', onRecenter: function () {}, notice: function () {}, onButton: function () {} };
  var $ = function (id) { return document.getElementById(id); };
  var clamp1 = function (v) { return Math.max(-1, Math.min(1, v)); };
  var round2 = function (v) { return Math.round(v * 100) / 100; };

  // Cal enviar? >5% en un eix, un eix que arriba o surt de 0, o un botó que canvia
  function changed(o) {
    return Math.abs(o.yaw - sent.yaw) > 0.05 || Math.abs(o.pitch - sent.pitch) > 0.05 ||
      (o.yaw === 0) !== (sent.yaw === 0) || (o.pitch === 0) !== (sent.pitch === 0) ||
      o.fire !== sent.fire || o.ext !== sent.ext;
  }
  // Màxim 20 enviaments per segon; l'últim estat sempre acaba sortint
  function flush() {
    timer = null;
    var o = { yaw: input.yaw, pitch: input.pitch, fire: input.fire, ext: input.ext || extLatch };
    if (!changed(o)) return;
    var wait = 50 - (Date.now() - lastSend);
    if (wait > 0) { timer = setTimeout(flush, wait); return; }
    sent = o; lastSend = Date.now(); extLatch = false;
    emit(o);
    if (o.ext && !input.ext) update(); // ja s'ha deixat anar: envia ext:false al següent forat
  }
  function update() { if (!timer) flush(); }

  // Eixos finals: joystick/teclat + giroscopi (si està actiu), limitats a -1..1
  function mix() {
    var g = api.mode === 'gyro' ? gyro.s : { yaw: 0, pitch: 0 };
    input.yaw = round2(clamp1(joyAx.yaw + g.yaw));
    input.pitch = round2(clamp1(joyAx.pitch + g.pitch));
    update();
  }

  // ---- Giroscopi ----
  var gyro = { s: { yaw: 0, pitch: 0 }, zero: null, needCal: true, got: false, listening: false };
  function screenAngle() {
    var o = screen.orientation, a = o && typeof o.angle === 'number' ? o.angle : (window.orientation || 0); // window.orientation: iOS antic
    return ((a % 360) + 360) % 360;
  }
  // Inclinació en graus segons com està girada la pantalla: steer (dreta +) i away (part de dalt lluny de mi +)
  // shortcut: prop de la vertical (gamma ±90) els angles d'Euler salten; cal calibrar sostenint-lo inclinat
  function tilt(e) {
    var a = screenAngle(), b = e.beta, g = e.gamma;
    if (a === 90) return { steer: b, away: g };
    if (a === 270) return { steer: -b, away: -g };
    if (a === 180) return { steer: -g, away: b };
    return { steer: g, away: -b };
  }
  function wrap(d) { return ((d + 540) % 360) - 180; }
  // Zona morta ±5°, rang ±30°, corba quadràtica
  function shape(d) {
    var a = Math.abs(d);
    if (a < 5) return 0;
    var v = Math.min(1, (a - 5) / 25);
    return Math.sign(d) * v * v;
  }
  function onOrient(e) {
    if (e.beta == null || e.gamma == null) return; // Android sense sensor envia nulls
    gyro.got = true;
    var t = tilt(e);
    if (gyro.needCal || !gyro.zero) { gyro.zero = t; gyro.needCal = false; }
    gyro.s.yaw += (shape(wrap(t.steer - gyro.zero.steer)) - gyro.s.yaw) * 0.2; // suavitzat exponencial 0,2
    gyro.s.pitch += (shape(-wrap(t.away - gyro.zero.away)) - gyro.s.pitch) * 0.2; // lluny = morro avall
    if (api.mode === 'gyro') mix();
  }
  window.addEventListener('orientationchange', function () { gyro.needCal = true; });

  function setMode(m) {
    api.mode = m;
    var b = $('mode');
    if (b) { b.textContent = m === 'gyro' ? 'GIRO' : 'JOYSTICK'; b.classList.toggle('gyro', m === 'gyro'); }
    mix();
  }
  function fallback() {
    setMode('joy');
    api.notice('Giroscopi no disponible: fes servir el joystick');
  }
  function startGyro(perm) {
    api.gyro = perm;
    if (perm !== 'granted') return fallback();
    gyro.needCal = true;
    setMode('gyro');
    if (!gyro.listening) { gyro.listening = true; window.addEventListener('deviceorientation', onOrient); }
    if (!gyro.got) setTimeout(function () { if (!gyro.got && api.mode === 'gyro') fallback(); }, 1000);
  }
  // Ha d'anar dins d'un clic (iOS): demana el permís i activa el giroscopi
  function askGyro() {
    var D = window.DeviceOrientationEvent;
    if (!D) return startGyro('none');
    if (typeof D.requestPermission !== 'function') return startGyro('granted');
    try {
      D.requestPermission().then(startGyro, function () { startGyro('denied'); });
    } catch (e) { startGyro('denied'); }
  }

  // ---- Joystick invisible: apareix on toca el polze esquerre ----
  function axis(v) {
    var a = Math.abs(v);
    if (a < DEAD) return 0;
    return Math.round(Math.sign(v) * Math.min(1, (a - DEAD) / (1 - DEAD)) * 100) / 100;
  }
  function joyRadius() { return Math.min(innerHeight * 0.22, 90); }
  function joyStart(id, x, y) {
    joy.id = id; joy.x0 = x; joy.y0 = y;
    var b = $('joyBase');
    b.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    b.hidden = false;
    joyMove(x, y);
  }
  function joyMove(x, y) {
    var R = joyRadius(), dx = (x - joy.x0) / R, dy = (y - joy.y0) / R, len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    $('joyKnob').style.transform = 'translate(' + dx * R + 'px,' + dy * R + 'px)';
    joyAx.yaw = axis(dx); joyAx.pitch = axis(-dy);
    mix();
  }
  function joyEnd() {
    joy.id = null; $('joyBase').hidden = true;
    joyAx.yaw = joyAx.pitch = 0; mix();
  }

  function setFire(on, id) { fireId = on ? id : null; $('fire').classList.toggle('on', on); input.fire = on; update(); }
  function pressExt(on) {
    input.ext = on;
    if (on) extLatch = true;
    $('ext').classList.toggle('on', on);
    update();
  }
  function flash(b) { b.classList.add('on'); setTimeout(function () { b.classList.remove('on'); }, 200); }
  function recenter() {
    flash($('recenter'));
    gyro.needCal = true; // la propera lectura del giroscopi és el zero nou
    api.onRecenter();
  }
  function toggleMode() {
    if (api.mode === 'gyro') setMode('joy');
    else askGyro(); // el toc és un gest d'usuari: a iOS pot demanar el permís
  }
  function releaseAll() {
    if (joy.id !== null) joyEnd();
    if (fireId !== null) setFire(false);
    if (input.ext) pressExt(false);
    keys = {}; joyAx.yaw = joyAx.pitch = 0; mix();
  }

  // Un toc nou: botó (FOC, EXTINTOR, RECENTRAR, mode) o, a la meitat esquerra, joystick
  var extId = null;
  function press(id, x, y, target) {
    var btn = target && target.closest ? target.closest('[data-ctl]') : null;
    var c = btn && btn.getAttribute('data-ctl');
    if (c === 'fire') { if (fireId === null) setFire(true, id); }
    else if (c === 'ext') { if (extId === null) { extId = id; pressExt(true); } }
    else if (c === 'recenter') recenter();
    else if (c === 'mode') toggleMode();
    else if (c) api.onButton(c); // altres botons (silenci): els porta play.js
    else if (joy.id === null && x < innerWidth / 2) joyStart(id, x, y);
  }
  function release(id) {
    if (id === joy.id) joyEnd();
    if (id === fireId) setFire(false);
    if (id === extId) { extId = null; pressExt(false); }
  }

  // Tocs multitouch amb identificadors; bloqueig de gestos fora del formulari (html.locked)
  function onTouch(e) {
    if (!document.documentElement.classList.contains('locked')) return;
    if (e.cancelable) e.preventDefault();
    if (!active) return;
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      if (e.type === 'touchstart') press(t.identifier, t.clientX, t.clientY, t.target);
      else if (e.type === 'touchmove') { if (t.identifier === joy.id) joyMove(t.clientX, t.clientY); }
      else release(t.identifier);
    }
  }
  ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (t) {
    document.addEventListener(t, onTouch, { passive: false });
  });

  // Ratolí, per provar-ho a l'ordinador
  document.addEventListener('mousedown', function (e) { if (active) press('mouse', e.clientX, e.clientY, e.target); });
  document.addEventListener('mousemove', function (e) { if (joy.id === 'mouse') joyMove(e.clientX, e.clientY); });
  document.addEventListener('mouseup', function () { if (active) release('mouse'); });
  window.addEventListener('blur', releaseAll);

  // Teclat: fletxes = yaw/pitch, espai = FOC, E = EXTINTOR
  var ARROWS = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1 };
  function onKey(e) {
    if (!active) return;
    var down = e.type === 'keydown';
    if (ARROWS[e.key]) {
      keys[e.key] = down;
      joyAx.yaw = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0);
      joyAx.pitch = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
      mix();
    }
    else if (e.key === ' ') { if (down !== input.fire) setFire(down, 'key'); }
    else if (e.key === 'e' || e.key === 'E') { if (!e.repeat) pressExt(down); }
    else return;
    e.preventDefault();
  }
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKey);

  // Pantalla completa (a iPhone no existeix o falla: s'ignora)
  function goFull() {
    var el = document.documentElement, fn = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!fn || document.fullscreenElement || document.webkitFullscreenElement) return;
    try { var p = fn.call(el); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }

  api.start = function (fn) { emit = fn; };
  api.setActive = function (on) { active = on; if (!on) releaseAll(); };
  // Clic de JUGAR: pantalla completa i giroscopi (permís a iOS + calibratge del zero)
  api.onPlayClick = function () { goFull(); askGyro(); };
  // Després de join:ok el servidor té l'input a zero: torna a enviar el que tinc
  api.resync = function () { sent = { yaw: 0, pitch: 0, fire: false, ext: false }; update(); };
  api._onOrient = onOrient; // per a les proves
  return api;
})();
