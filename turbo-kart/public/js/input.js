const vib = p => { try { navigator.vibrate && navigator.vibrate(p); } catch { } };
// ============================================================
//  Controles: teclado, joystick táctil analógico y mando (Gamepad API)
// ============================================================
export class Input {
  constructor({ onItem, onReset, onAnyInput }) {
    this.keys = {}; this.touch = { gas: false, brake: false, drift: false };
    this.joy = { x: 0, y: 0, active: false };
    this.onItem = onItem; this.onReset = onReset;
    this.kSteer = 0; this.lastPad = {};
    addEventListener('keydown', e => {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      if (!this.keys[e.code] && ['KeyE', 'KeyX', 'ControlLeft', 'ControlRight'].includes(e.code)) onItem();
      if (!this.keys[e.code] && e.code === 'KeyR') onReset();
      this.keys[e.code] = true; onAnyInput();
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', e => { this.keys[e.code] = false; });
    addEventListener('blur', () => { for (const k in this.keys) this.keys[k] = false; });
    this.setupTouch(onAnyInput);
  }

  setupTouch(onAnyInput) {
    // Botones (gas, freno, derrape)
    document.querySelectorAll('#touch [data-k]').forEach(b => {
      const k = b.dataset.k;
      const on = e => { e.preventDefault(); this.touch[k] = true; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch { } onAnyInput(); vib(8); };
      const off = () => { this.touch[k] = false; b.classList.remove('on'); };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
    });
    const itemBtn = document.getElementById('btn-item');
    itemBtn.addEventListener('pointerdown', e => { e.preventDefault(); this.onItem(); vib(15); });
    document.getElementById('btn-reset').addEventListener('pointerdown', e => { e.preventDefault(); this.onReset(); });

    // Joystick analógico: aparece donde pones el pulgar (mitad izquierda de la pantalla)
    const zone = document.getElementById('joy-zone'), base = document.getElementById('joy-base'), knob = document.getElementById('joy-knob');
    const R = 60; let id = null, cx = 0, cy = 0;
    const move = (x, y) => {
      let dx = x - cx, dy = y - cy; const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.joy.x = dx / R; this.joy.y = dy / R;
    };
    zone.addEventListener('pointerdown', e => {
      if (id !== null) return; e.preventDefault(); onAnyInput();
      id = e.pointerId; try { zone.setPointerCapture(id); } catch { }
      cx = e.clientX; cy = e.clientY;
      base.style.left = cx + 'px'; base.style.top = cy + 'px'; base.classList.add('active');
      this.joy.active = true; move(cx, cy);
    });
    zone.addEventListener('pointermove', e => { if (e.pointerId === id) move(e.clientX, e.clientY); });
    const end = e => { if (e.pointerId !== id) return; id = null; this.joy = { x: 0, y: 0, active: false }; knob.style.transform = ''; base.classList.remove('active'); };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  }

  // Devuelve la entrada combinada. dt para suavizar el volante del teclado.
  read(dt) {
    const k = this.keys;
    let throttle = (k.ArrowUp || k.KeyW || this.touch.gas) ? 1 : 0;
    let brake = (k.ArrowDown || k.KeyS || this.touch.brake) ? 1 : 0;
    let drift = !!(k.Space || k.ShiftLeft || k.ShiftRight || this.touch.drift);

    // Teclado: el volante entra progresivamente y vuelve al centro más rápido (más fino)
    const target = ((k.ArrowRight || k.KeyD) ? 1 : 0) - ((k.ArrowLeft || k.KeyA) ? 1 : 0);
    const rate = target === 0 ? 9 : (Math.sign(target) !== Math.sign(this.kSteer) ? 12 : 5.5);
    this.kSteer += (target - this.kSteer) * Math.min(1, dt * rate);
    if (Math.abs(this.kSteer) < 0.01 && target === 0) this.kSteer = 0;
    let steer = this.kSteer, analog = false;

    // Joystick táctil con zona muerta y curva de respuesta (precisión en el centro)
    if (this.joy.active) {
      const dz = 0.12, ax = Math.abs(this.joy.x);
      if (ax > dz) { steer = Math.sign(this.joy.x) * Math.pow((ax - dz) / (1 - dz), 1.35); analog = true; } else steer = 0;
      if (this.joy.y < -0.35) throttle = 1;
      if (this.joy.y > 0.55) brake = 1;
    }

    // Mando (Xbox/PlayStation): stick izq. dirección, RT/A gas, LT/B freno, RB/X derrape, LB/Y objeto
    let pads = [];
    try { pads = (navigator.getGamepads && navigator.getGamepads()) || []; } catch { pads = []; } // bloqueado en algunos visores/iframes
    for (const p of pads) {
      if (!p) continue;
      const sx = p.axes[0] || 0;
      if (Math.abs(sx) > 0.12) { steer = Math.sign(sx) * Math.pow((Math.abs(sx) - 0.12) / 0.88, 1.35); analog = true; }
      const b = i => p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.3);
      if (b(7) || b(0)) throttle = 1;
      if (b(6) || b(1)) brake = 1;
      if (b(5) || b(2)) drift = true;
      const itemNow = b(4) || b(3);
      if (itemNow && !this.lastPad.item) this.onItem();
      const resetNow = b(8);
      if (resetNow && !this.lastPad.reset) this.onReset();
      this.lastPad = { item: itemNow, reset: resetNow };
    }
    return { throttle, brake, steer, drift, analog, smoothed: !analog };
  }
}
