/* ===== CAMP DEL CODI ("Uneix-te") ===== */
const form = document.getElementById('join');
const input = document.getElementById('code');
const err = document.getElementById('err');

// Qualsevol botó "Uneix-te" mostra el camp i hi posa el focus
document.querySelectorAll('[data-join]').forEach(b => b.addEventListener('click', () => {
  form.hidden = false;
  input.focus();
  // Scroll suau cap al formulari
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}));

// Sempre en majúscules i només lletres
input.addEventListener('input', () => {
  input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '');
  err.textContent = '';
});

form.addEventListener('submit', e => {
  e.preventDefault();
  if (input.value.length !== 4) {
    err.textContent = 'Escriu el codi de 4 lletres.';
    return;
  }
  location.href = '/play?code=' + input.value;
});

/* ===== TANCS DE FONS (canvas decoratiu) ===== */
const TANK_COLORS = [
  '#e6194b', '#3cb44b', '#4363d8', '#ffe119',
  '#f58231', '#911eb4', '#42d4f4', '#f032e6'
];

const canvas = document.getElementById('bg');
if (canvas) {
  const ctx = canvas.getContext('2d');
  let W, H;
  const tanks = [];
  const NUM_TANKS = 5;

  function resize() {
    W = canvas.width = canvas.offsetWidth;
    H = canvas.height = canvas.offsetHeight;
  }

  function initTanks() {
    tanks.length = 0;
    for (let i = 0; i < NUM_TANKS; i++) {
      tanks.push({
        x: Math.random() * W,
        y: Math.random() * H,
        angle: Math.random() * Math.PI * 2,
        turnSpeed: (Math.random() - 0.5) * 0.01,
        speed: 0.3 + Math.random() * 0.4,
        color: TANK_COLORS[i % TANK_COLORS.length],
        size: 14
      });
    }
  }

  function drawTank(t) {
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);

    // Cos del tanc (rectangle arrodonit simplificat)
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.roundRect(-t.size, -t.size * 0.75, t.size * 2, t.size * 1.5, 3);
    ctx.fill();

    // Cadenes
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillRect(-t.size, -t.size * 0.75, t.size * 2, 4);
    ctx.fillRect(-t.size, t.size * 0.75 - 4, t.size * 2, 4);

    // Torreta
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.arc(0, 0, t.size * 0.45, 0, Math.PI * 2);
    ctx.fill();

    // Canó
    ctx.fillStyle = t.color;
    ctx.fillRect(-2, -t.size * 1.1, 4, t.size * 0.7);

    ctx.restore();
  }

  function update() {
    for (const t of tanks) {
      t.angle += t.turnSpeed;
      t.x += Math.sin(t.angle) * t.speed;
      t.y -= Math.cos(t.angle) * t.speed;

      // Rebota suaument als límits
      if (t.x < -40) t.x = W + 40;
      if (t.x > W + 40) t.x = -40;
      if (t.y < -40) t.y = H + 40;
      if (t.y > H + 40) t.y = -40;
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    for (const t of tanks) drawTank(t);
  }

  let running = true;
  function loop() {
    if (!running) return;
    update();
    draw();
    requestAnimationFrame(loop);
  }

  // Respecta prefers-reduced-motion
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  function handleMotion() {
    running = !motionQuery.matches;
    if (running) loop();
  }
  motionQuery.addEventListener('change', handleMotion);

  resize();
  initTanks();
  handleMotion();

  window.addEventListener('resize', () => {
    resize();
    // Re-posiciona els tancs si la mida canvia molt
    for (const t of tanks) {
      if (t.x > W) t.x = Math.random() * W;
      if (t.y > H) t.y = Math.random() * H;
    }
  });
}
