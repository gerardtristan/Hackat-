/* ===== HUB DELS JOCS: targetes, formulari "Uneix-te" i fons animat ===== */
/* global KART_URL, COLLECTION, GAMES */

// Crea un element amb classe i text opcionals
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/* ===== NOM DE LA COL·LECCIÓ ===== */
document.querySelectorAll('[data-collection]').forEach(e => { e.textContent = COLLECTION; });
document.title = COLLECTION + ' · Tres jocs. Un projector.';

/* ===== TARGETES ===== */
function gameCard(g) {
  const card = el('article', 'game-card');
  card.id = 'joc-' + g.id;
  card.style.setProperty('--game', g.accent);
  card.setAttribute('aria-labelledby', 'nom-' + g.id);
  if (!g.disponible) card.classList.add('is-soon');

  // Capçalera: nom, jugadors i "Aviat"
  const head = el('div', 'game-head');
  const name = el('h3', 'game-name', g.nom);
  name.id = 'nom-' + g.id;
  head.append(name, el('span', 'game-players', g.jugadors));
  if (!g.disponible) head.append(el('span', 'game-badge', 'Aviat'));
  card.append(head, el('p', 'game-tagline', g.frase), el('p', 'game-desc', g.descripcio));

  // Galeria de captures (o un requadre buit)
  const gallery = el('div', 'game-gallery');
  if (g.captures.length) {
    // només enfocable si hi ha captures per lliscar
    gallery.tabIndex = 0;
    gallery.setAttribute('role', 'region');
    gallery.setAttribute('aria-label', 'Captures de ' + g.nom);
  }
  if (g.captures.length) {
    for (const c of g.captures) {
      const fig = el('figure', 'shot');
      const img = el('img');
      img.src = g.carpeta + c.fitxer;
      img.alt = c.alt;
      img.loading = 'lazy';
      fig.append(img);
      gallery.append(fig);
    }
  } else {
    gallery.append(el('div', 'shot shot-empty', 'Captura aviat'));
  }
  card.append(gallery);

  // Tràiler: només es mostra si el fitxer existeix
  const trailer = el('div', 'game-trailer');
  trailer.hidden = true;
  const video = el('video');
  video.preload = 'none';
  video.controls = true;
  video.muted = true;
  video.playsInline = true;
  trailer.append(video);
  card.append(trailer);
  if (g.trailer) {
    fetch(g.trailer, { method: 'HEAD' })
      .then(r => { if (r.ok) { video.src = g.trailer; trailer.hidden = false; } })
      .catch(() => {});
  }

  // Botons
  const actions = el('div', 'game-actions');
  let create;
  if (g.disponible) {
    create = el('a', 'btn btn-primary', 'Crear partida');
    create.href = g.screenUrl;
  } else {
    create = el('button', 'btn btn-primary', 'Crear partida');
    create.type = 'button';
    create.disabled = true;
  }
  const joinBtn = el('button', 'btn btn-ghost', 'Uneix-te');
  joinBtn.type = 'button';
  joinBtn.dataset.join = '';
  joinBtn.setAttribute('aria-expanded', 'false');
  joinBtn.setAttribute('aria-controls', 'join-' + g.id);
  joinBtn.disabled = !g.disponible;
  actions.append(create, joinBtn);
  card.append(actions);

  // Formulari del codi
  const form = el('form', 'game-join');
  form.id = 'join-' + g.id;
  form.hidden = true;
  form.noValidate = true;
  const label = el('label', 'game-join-label', 'Codi de la sala');
  label.htmlFor = 'code-' + g.id;
  const row = el('div', 'join-row');
  const input = el('input', 'game-code');
  input.id = 'code-' + g.id;
  input.maxLength = 4;
  input.placeholder = 'CODI';
  input.autocomplete = 'off';
  input.setAttribute('autocapitalize', 'characters');
  input.spellcheck = false;
  input.inputMode = 'text';
  const submit = el('button', 'btn btn-primary', 'Entra');
  submit.type = 'submit';
  row.append(input, submit);
  const err = el('p', 'error');
  err.setAttribute('role', 'alert');
  form.append(label, row, err);
  card.append(form);

  if (g.disponible) {
    // Obre i tanca el formulari
    joinBtn.addEventListener('click', () => {
      form.hidden = !form.hidden;
      joinBtn.setAttribute('aria-expanded', String(!form.hidden));
      if (!form.hidden) input.focus();
    });
    // Sempre en majúscules, només lletres i xifres
    input.addEventListener('input', () => {
      input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      err.textContent = '';
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const code = input.value;
      if (code.length !== 4) {
        err.textContent = g.id === 'kart' ? 'Escriu el codi de 4 caràcters.' : 'Escriu el codi de 4 lletres.';
      } else if (!g.codi.test(code)) {
        err.textContent = 'Aquest codi no és vàlid.';
      } else {
        location.href = g.playUrl + code;
      }
    });
  }

  // Més informació
  if (g.infoUrl) {
    const more = el('a', 'game-more', 'Més informació →');
    more.href = g.infoUrl;
    card.append(more);
  }
  return card;
}

const games = document.getElementById('games');
if (games) GAMES.forEach(g => games.append(gameCard(g)));

// Desperta el servidor del Kart a Render (pla gratuït)
if (KART_URL) fetch(KART_URL + '/health', { mode: 'no-cors' }).catch(() => {});

/* ===== FONS: un tanc, un avió i un kart de cada color ===== */
const canvas = document.getElementById('bg');
if (canvas) {
  const ctx = canvas.getContext('2d');
  const DARK = 'rgba(0,0,0,.35)';
  let W = 0, H = 0;

  // Formes mirant cap a +x
  const SHAPES = {
    tanc(c) {
      ctx.fillStyle = c; ctx.fillRect(-12, -9, 24, 18);
      ctx.fillStyle = DARK; ctx.fillRect(-12, -9, 24, 4); ctx.fillRect(-12, 5, 24, 4);
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(0, -2, 17, 4);
    },
    avio(c) {
      ctx.fillStyle = c; ctx.beginPath();
      ctx.moveTo(16, 0); ctx.lineTo(10, -3); ctx.lineTo(3, -3); ctx.lineTo(-3, -16); ctx.lineTo(-8, -16);
      ctx.lineTo(-5, -3); ctx.lineTo(-11, -3); ctx.lineTo(-15, -8); ctx.lineTo(-17, -8); ctx.lineTo(-15, 0);
      ctx.lineTo(-17, 8); ctx.lineTo(-15, 8); ctx.lineTo(-11, 3); ctx.lineTo(-5, 3); ctx.lineTo(-8, 16);
      ctx.lineTo(-3, 16); ctx.lineTo(3, 3); ctx.lineTo(10, 3); ctx.closePath(); ctx.fill();
    },
    kart(c) {
      ctx.fillStyle = DARK;
      ctx.fillRect(4, -10, 7, 4); ctx.fillRect(4, 6, 7, 4); ctx.fillRect(-11, -11, 8, 5); ctx.fillRect(-11, 6, 8, 5);
      ctx.fillStyle = c; ctx.fillRect(-12, -6, 26, 12);
      ctx.fillStyle = DARK; ctx.beginPath(); ctx.arc(-3, 0, 4, 0, Math.PI * 2); ctx.fill();
    }
  };
  const KINDS = [
    { shape: 'tanc', color: '#ffcc33', speed: 0.4 },
    { shape: 'avio', color: '#ff7a3d', speed: 1.1 },
    { shape: 'kart', color: '#42d4f4', speed: 0.8 }
  ];
  const sprites = [];

  function resize() {
    W = canvas.width = canvas.offsetWidth;
    H = canvas.height = canvas.offsetHeight;
  }

  function init() {
    sprites.length = 0;
    for (let i = 0; i < 6; i++) {
      const k = KINDS[i % KINDS.length];
      sprites.push({
        ...k,
        x: Math.random() * W,
        y: Math.random() * H,
        angle: Math.random() * Math.PI * 2,
        turn: (Math.random() - 0.5) * 0.012,
        speed: k.speed * (0.8 + Math.random() * 0.4)
      });
    }
  }

  function update() {
    for (const s of sprites) {
      s.angle += s.turn;
      s.x += Math.cos(s.angle) * s.speed;
      s.y += Math.sin(s.angle) * s.speed;
      // Surt per un costat i entra per l'altre
      if (s.x < -40) s.x = W + 40;
      if (s.x > W + 40) s.x = -40;
      if (s.y < -40) s.y = H + 40;
      if (s.y > H + 40) s.y = -40;
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    for (const s of sprites) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      SHAPES[s.shape](s.color);
      ctx.restore();
    }
  }

  // Respecta prefers-reduced-motion: un sol fotograma quiet
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let running = false;
  function loop() {
    if (!running) return;
    update();
    draw();
    requestAnimationFrame(loop);
  }
  function handleMotion() {
    const was = running;
    running = !motion.matches;
    if (running && !was) loop();
    if (!running) draw();
  }
  if (motion.addEventListener) motion.addEventListener('change', handleMotion);

  resize();
  init();
  handleMotion();

  window.addEventListener('resize', () => {
    resize();
    for (const s of sprites) {
      if (s.x > W) s.x = Math.random() * W;
      if (s.y > H) s.y = Math.random() * H;
    }
    if (!running) draw();
  });
}
