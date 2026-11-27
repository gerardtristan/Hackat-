// Tancs decoratius al fons del hero. Dibuixa amb window.TKDraw (shared/draw.js) si existeix.
(function () {
  const canvas = document.getElementById('hero-bg');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SPEED = 30; // px/s, lent
  let w = 0, h = 0, tanks = [];

  function colors() {
    return (window.TK_COLORS && window.TK_COLORS.tanks) ||
      ['#e6194b', '#3cb44b', '#4363d8', '#ffe119', '#f58231', '#911eb4', '#42d4f4', '#f032e6'];
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Un tanc per cada ~200 px d'amplada, entre 4 i 8
    const n = Math.max(4, Math.min(8, Math.round(w / 200)));
    if (tanks.length !== n) {
      tanks = Array.from({ length: n }, (_, i) => ({
        x: Math.random() * w, y: Math.random() * h,
        a: Math.random() * Math.PI * 2, turn: 0, color: colors()[i]
      }));
    }
    draw();
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    const D = window.TKDraw;
    if (!D || !D.drawTank) return; // shared/draw.js encara no hi és: no dibuixem
    for (const t of tanks) D.drawTank(ctx, t.x, t.y, t.a, t.color, true);
  }

  function step(dt) {
    const m = 30; // marge perquè surtin del tot abans de reaparèixer
    for (const t of tanks) {
      if (Math.random() < dt * 0.5) t.turn = (Math.random() - 0.5) * 1.2; // canvia de gir de tant en tant
      t.a += t.turn * dt;
      t.x += Math.cos(t.a) * SPEED * dt;
      t.y += Math.sin(t.a) * SPEED * dt;
      if (t.x < -m) t.x = w + m; else if (t.x > w + m) t.x = -m;
      if (t.y < -m) t.y = h + m; else if (t.y > h + m) t.y = -m;
    }
  }

  let last = performance.now();
  function frame(now) {
    step(Math.min(0.1, (now - last) / 1000));
    last = now;
    draw();
    requestAnimationFrame(frame);
  }

  addEventListener('resize', resize);
  resize();
  if (!still) requestAnimationFrame(frame);
})();
