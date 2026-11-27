// ============================================================
//  IA de los bots: siguen la trazada, frenan en curvas, derrapan,
//  recogen cajas y usan objetos con criterio.
// ============================================================
import { SAMPLES } from './tracks.js';
import { rnd } from './fx.js';

export class BotBrain {
  constructor(racer, skill) {
    this.r = racer; this.skill = skill; // 0.85 .. 1
    this.lane = rnd(-3, 3); this.laneT = 0; this.driftT = 0; this.itemT = rnd(1, 3); this.stuck = 0; this.reverseT = 0;
  }
  input(dt, track, ctx) {
    const r = this.r;
    // cambia de carril de vez en cuando (para variar y pillar cajas)
    this.laneT -= dt;
    if (this.laneT <= 0) { this.laneT = rnd(2, 5); this.lane = rnd(-track.H + 3, track.H - 3); }
    // atasco contra un muro: marcha atrás un momento
    if (Math.abs(r.speed) < 3 && ctx.racing && r.spin <= 0) this.stuck += dt; else this.stuck = 0;
    if (this.stuck > 1.2) { this.reverseT = 0.9; this.stuck = 0; }
    if (this.reverseT > 0) { this.reverseT -= dt; return { throttle: 0, brake: 1, steer: Math.sign(track.lateral(r.x, r.z, r.idx)) || 1, drift: false }; }

    const look = Math.round(10 + Math.max(0, r.speed) * 0.5);
    // en tramos con precipicio: carril pegado al lado seguro
    for (const e of track.edges) { const ii = (r.idx + 15) % SAMPLES; if (ii >= e.i0 - 20 && ii <= e.i1) this.lane = -e.side * 3.5; }
    const curvAhead = track.curv[(r.idx + look) % SAMPLES];
    // en curva: trazada por el interior
    const lane = this.lane * 0.4 + (-Math.sign(curvAhead) * Math.min(1, Math.abs(curvAhead) * 1.5)) * (track.H - 3) * -1;
    const aim = track.point(r.idx + look, lane);
    const want = Math.atan2(aim.x - r.x, aim.z - r.z);
    let d = ((want - r.rot + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    let steer = Math.max(-1, Math.min(1, -d * 2.6));

    // velocidad objetivo según curvatura + "rubber band" respecto al jugador
    const k = Math.abs(curvAhead);
    let target = (46 - k * 18) * this.skill;
    if (ctx.gap > 0) target *= Math.min(1.1, 1 + ctx.gap * 0.0006);   // va por detrás del jugador: aprieta
    else target *= Math.max(0.9, 1 + ctx.gap * 0.0004);                // va por delante: afloja un poco
    const throttle = r.speed < target ? 1 : 0;
    const brake = r.speed > target + 6 ? 1 : 0;

    // derrape en curvas largas para conseguir mini-turbos
    let drift = false;
    if (this.driftT > 0) { this.driftT -= dt; drift = true; if (Math.abs(curvAhead) < 0.25) this.driftT = 0; }
    else if (k > 0.55 && r.speed > 30 && Math.random() < dt * 1.5 * this.skill) { this.driftT = rnd(1.0, 2.3); drift = true; }
    if (drift && r.driftDir === 0) steer = Math.sign(curvAhead) || Math.sign(steer);

    // truco en los saltos
    if (r.air && r.canTrick && !r.trick && Math.random() < 0.6 * this.skill) drift = !this.trickPulse; this.trickPulse = drift && r.air;

    // objetos
    let useItem = false;
    if (r.item) {
      this.itemT -= dt;
      const ahead = ctx.ahead, behind = ctx.behind;
      if (r.item === 'missile' && ahead) useItem = this.itemT < 0;
      else if (r.item === 'ball' && ahead && ahead.dist < 70) {
        const ang = Math.atan2(ahead.x - r.x, ahead.z - r.z); const da = Math.abs(((ang - r.rot + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI);
        useItem = da < 0.25;
      }
      else if (r.item === 'oil' && behind && behind.dist < 25) useItem = true;
      else if (r.item === 'turbo' && k < 0.2) useItem = this.itemT < 0;
      else if (r.item === 'shield') useItem = ctx.threat || this.itemT < -6;
      if (this.itemT < -10) useItem = true;
      if (useItem) this.itemT = rnd(1, 3);
    }
    return { throttle, brake, steer, drift, useItem };
  }
}
