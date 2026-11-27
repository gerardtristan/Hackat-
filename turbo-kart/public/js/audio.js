// ============================================================
//  Sonido sintetizado con Web Audio (sin archivos de audio)
//  - Motor con marchas: las revoluciones suben y caen al cambiar
//  - Petardeos al soltar el gas, derrape de neumáticos, viento,
//    turbo, y el motor de los rivales cercanos
// ============================================================
const GEARS = [0, 10, 19, 28, 37, 46, 80]; // velocidades a las que cambia de marcha

function makeDistortion(ctx, amount) {
  const n = 1024, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; curve[i] = (1 + amount) * x / (1 + amount * Math.abs(x)); }
  const ws = ctx.createWaveShaper(); ws.curve = curve; ws.oversample = '2x'; return ws;
}

class EngineVoice {
  constructor(ctx, out, noiseBuf, { volume = 1, pitch = 1 } = {}) {
    this.ctx = ctx; this.vol = volume; this.pitch = pitch; this.rpm = 0.2; this.gear = 1;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.detune.value = 9;
    const sub = ctx.createOscillator(); sub.type = 'square';
    const g1 = ctx.createGain(), g2 = ctx.createGain(), gs = ctx.createGain();
    g1.gain.value = 0.5; g2.gain.value = 0.28; gs.gain.value = 0.35;
    // "rugosidad" del motor: ruido modulado
    const nz = ctx.createBufferSource(); nz.buffer = noiseBuf; nz.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.Q.value = 1.2; nf.frequency.value = 300;
    const ng = ctx.createGain(); ng.gain.value = 0.25;
    const mix = ctx.createGain();
    const dist = makeDistortion(ctx, 6);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.5; lp.frequency.value = 800;
    const master = ctx.createGain(); master.gain.value = 0;
    o1.connect(g1); o2.connect(g2); sub.connect(gs); nz.connect(nf); nf.connect(ng);
    [g1, g2, gs, ng].forEach(n => n.connect(mix));
    mix.connect(dist); dist.connect(lp); lp.connect(master); master.connect(out);
    o1.start(); o2.start(); sub.start(); nz.start();
    Object.assign(this, { o1, o2, sub, nf, lp, master });
  }
  // speed: velocidad del kart, throttle 0..1, boost bool, gain 0..1 (distancia)
  update(speed, throttle, boost, gain, dt) {
    const t = this.ctx.currentTime, s = Math.abs(speed);
    let g = 1; while (g < GEARS.length - 1 && s > GEARS[g]) g++;
    if (g !== this.gear) { this.shifted = g > this.gear; this.gear = g; }
    const lo = GEARS[g - 1], hi = GEARS[g];
    const target = Math.min(1.05, 0.22 + 0.78 * (s - lo) / (hi - lo) + (throttle && s < 2 ? 0.25 : 0));
    this.rpm += (target - this.rpm) * Math.min(1, dt * (this.shifted ? 14 : 7));
    this.shifted = false;
    const f = (38 + this.rpm * 120 + (boost ? 22 : 0)) * this.pitch;
    this.o1.frequency.setTargetAtTime(f, t, 0.03);
    this.o2.frequency.setTargetAtTime(f * 2.01, t, 0.03);
    this.sub.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.nf.frequency.setTargetAtTime(f * 3, t, 0.05);
    this.lp.frequency.setTargetAtTime(350 + this.rpm * 1400 * (throttle ? 1 : 0.55) + (boost ? 900 : 0), t, 0.05);
    this.master.gain.setTargetAtTime(gain * this.vol * (0.05 + (throttle ? 0.05 : 0.02) + this.rpm * 0.03), t, 0.06);
  }
  mute() { this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); }
}

export class AudioSys {
  constructor() { this.ctx = null; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
      this.out = ctx.createGain(); this.out.gain.value = 0.9; this.out.connect(comp); comp.connect(ctx.destination);
      const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = nb;
      this.engine = new EngineVoice(ctx, this.out, nb);
      this.others = [new EngineVoice(ctx, this.out, nb, { volume: 0.55, pitch: 1.08 }), new EngineVoice(ctx, this.out, nb, { volume: 0.5, pitch: 0.94 })];
      // neumáticos derrapando
      const sk = ctx.createBufferSource(); sk.buffer = nb; sk.loop = true;
      const skf = ctx.createBiquadFilter(); skf.type = 'bandpass'; skf.frequency.value = 1400; skf.Q.value = 3;
      this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0; sk.connect(skf); skf.connect(this.skidGain); this.skidGain.connect(this.out); sk.start();
      this.skidF = skf;
      // gravilla/fuera de pista
      const gr = ctx.createBufferSource(); gr.buffer = nb; gr.loop = true;
      const grf = ctx.createBiquadFilter(); grf.type = 'lowpass'; grf.frequency.value = 500;
      this.gravelGain = ctx.createGain(); this.gravelGain.gain.value = 0; gr.connect(grf); grf.connect(this.gravelGain); this.gravelGain.connect(this.out); gr.start();
      // viento
      const wn = ctx.createBufferSource(); wn.buffer = nb; wn.loop = true;
      const wf = ctx.createBiquadFilter(); wf.type = 'highpass'; wf.frequency.value = 2500;
      this.windGain = ctx.createGain(); this.windGain.gain.value = 0; wn.connect(wf); wf.connect(this.windGain); this.windGain.connect(this.out); wn.start();
      this.lastThrottle = 0; this.popT = 0;
    } catch { this.ctx = null; }
  }
  // Estado del kart propio + rivales cercanos [{speed, dist}]
  update(dt, me, inp, active, near) {
    if (!this.ctx || !me) return;
    try { this._update(dt, me, inp, active, near); } catch (e) { console.warn('audio', e); }
  }
  _update(dt, me, inp, active, near) {
    const t = this.ctx.currentTime, s = Math.abs(me.speed);
    if (!active) { this.engine.mute(); this.others.forEach(o => o.mute()); this.skidGain.gain.setTargetAtTime(0, t, 0.1); this.gravelGain.gain.setTargetAtTime(0, t, 0.1); this.windGain.gain.setTargetAtTime(0, t, 0.1); return; }
    const thr = inp && inp.throttle && me.spin <= 0 ? 1 : 0;
    this.engine.update(me.speed, thr, me.boost > 0, 1, dt);
    // petardeo del escape al soltar el gas a altas vueltas
    if (this.lastThrottle && !thr && this.engine.rpm > 0.6) this.popT = 0.5;
    this.lastThrottle = thr;
    if (this.popT > 0) { this.popT -= dt; if (Math.random() < dt * 14) this.pop(); }
    const skid = (me.driftDir ? 0.11 : 0) + (inp && inp.brake && me.speed > 20 ? 0.08 : 0) + (me.spin > 0 ? 0.12 : 0);
    this.skidGain.gain.setTargetAtTime(skid * Math.min(1, s / 25), t, 0.05);
    this.skidF.frequency.setTargetAtTime(1100 + (me.driftCharge || 0) * 250, t, 0.1);
    this.gravelGain.gain.setTargetAtTime(me.offroad && s > 4 ? 0.12 * Math.min(1, s / 20) : 0, t, 0.08);
    this.windGain.gain.setTargetAtTime(Math.max(0, s - 20) * 0.0016 + (me.boost > 0 ? 0.04 : 0), t, 0.1);
    this.others.forEach((v, i) => { const o = near[i]; if (o) v.update(o.speed, 1, false, Math.max(0, 1 - o.dist / 60), dt); else v.mute(); });
  }
  pop() {
    const ctx = this.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = 900; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    s.connect(f); f.connect(g); g.connect(this.out); s.start(t, Math.random()); s.stop(t + 0.08);
  }
  tone(freq, dur = 0.18, vol = 0.1, type = 'square', slide = 0) {
    if (!this.ctx) return; const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.out); o.start(); o.stop(t + dur + 0.05);
  }
  noiseHit(dur = 0.3, vol = 0.2, freq = 800) {
    if (!this.ctx) return; const ctx = this.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.out); s.start(t, Math.random()); s.stop(t + dur);
  }
}
