// Ales de Cendra · sons de la cabina amb Web Audio (sense fitxers). Silenci recordat a localStorage "ales:mut"
window.ACSound = (function () {
  var ctx = null, master = null, noiseBuf = null, eng = null, lastShot = 0, muted = false;
  try { muted = localStorage.getItem('ales:mut') === '1'; } catch (e) {}

  // Crea o reprèn l'AudioContext; cal cridar-ho dins d'un gest (clic de JUGAR, iOS)
  function unlock() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.6;
        master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { ctx = null; }
  }
  function ok() { return ctx && !muted && ctx.state === 'running'; }

  // Volum que cau de cop fins a 0 en dur segons
  function out(node, vol, dur) {
    var g = ctx.createGain(), t = ctx.currentTime;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    node.connect(g); g.connect(master);
    return t;
  }
  function tone(type, f0, f1, vol, dur) {
    var o = ctx.createOscillator(), t = out(o, vol, dur);
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.start(t); o.stop(t + dur);
  }
  function burst(freq, vol, dur) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
    s.connect(f);
    var t = out(f, vol, dur);
    s.start(t); s.stop(t + dur);
  }

  var api = {
    unlock: unlock,
    muted: function () { return muted; },
    setMuted: function (m) {
      muted = m;
      try { localStorage.setItem('ales:mut', m ? '1' : '0'); } catch (e) {}
      if (master) master.gain.value = m ? 0 : 0.6;
    },
    shot: function () {
      var now = Date.now();
      if (!ok() || now - lastShot < 80) return; // com a màxim un tret cada 80 ms
      lastShot = now;
      tone('square', 900, 260, 0.06, 0.06); burst(3500, 0.05, 0.05);
    },
    hit: function () { if (ok()) { tone('triangle', 520, 110, 0.25, 0.15); burst(1600, 0.2, 0.12); } },
    boom: function (v) { if (ok()) { burst(500, 0.7 * v, 0.9); tone('sine', 110, 30, 0.5 * v, 0.8); } },
    pickup: function () { if (ok()) { tone('sine', 520, 1040, 0.18, 0.12); setTimeout(function () { if (ok()) tone('sine', 780, 1560, 0.15, 0.15); }, 90); } },
    alarm: function () { if (ok()) { tone('square', 880, 880, 0.08, 0.12); setTimeout(function () { if (ok()) tone('square', 660, 660, 0.08, 0.12); }, 150); } },
    // Brunzit de motor molt suau: on = volant, turbo = puja de to
    engine: function (on, turbo) {
      if (!ctx) return;
      if (!eng) {
        var o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = 60;
        f.type = 'lowpass'; f.frequency.value = 380;
        g.gain.value = 0;
        o.connect(f); f.connect(g); g.connect(master); o.start();
        eng = { o: o, g: g, key: '' };
      }
      var key = on + '' + turbo;
      if (eng.key === key) return; // només quan canvia
      eng.key = key;
      var t = ctx.currentTime;
      eng.g.gain.setTargetAtTime(on ? 0.035 : 0, t, 0.3);
      eng.o.frequency.setTargetAtTime(turbo ? 100 : 60, t, 0.4);
    }
  };
  return api;
})();
