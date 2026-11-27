# Tankada · Guia de la web pública

Nov 27, 2026 · @Gerard Tristan i Bisellach

## Què has de fer

Has de fer la web de presentació de Tankada, que es veu a l'arrel `/` de la mateixa URL de Render on corre el joc. És la porta d'entrada: el jurat i el públic hi arriben, entenen el joc en 10 segons i amb un clic creen una partida o s'hi uneixen.

- **Dos botons a dalt de tot:** "Crear partida" porta a `/screen` (la pantalla del projector) i "Uneix-te" porta a `/play` amb un camp per escriure el codi de 4 lletres.
- **Fitxers teus:** `public/index.html`, `public/landing.css`, `public/landing.js` i la carpeta `public/assets/`. No toquis res més del repo.
- **Sense framework:** HTML, CSS i JS pla. Les fonts, de Google Fonts. Res d'instal·lar.
- **Pensada primer per a mòbil:** la majoria la obriran escanejant el QR.
- **Mateix estil que el joc:** colors, fonts i to de la secció "Guia d'estil" d'aquest document, que són els mateixos que fan servir `/screen` i `/play`.

Tot el que surt aquí coincideix amb el [pla del joc](https://claude.ai/artifact/VVjruMxrshy8sVEV9hiuYX) i amb el `CLAUDE.md` del repo **Hackato**. Si hi veus alguna diferència, mana el `CLAUDE.md`.

## Textos llestos per enganxar

Aquests són els textos definitius de la web, en l'ordre en què surten. Copia'ls tal qual; si un no hi cap, escurça'l però mantén l'imperatiu i el to curt.

### 1. Barra de dalt (fixa)

- Logo: **TANKADA**
- Botó secundari: **Crear partida** → `/screen`
- Botó principal: **Uneix-te** → obre el camp del codi

### 2. Hero

- Títol: **TANKADA**
- Frase: **Batalla de tancs al projector. El teu mòbil és el comandament.**
- Subtítol: De 2 a 8 jugadors a la mateixa sala. Sense instal·lar res: escaneja el QR i juga.
- Botó gran 1: **Crear partida**
- Botó gran 2: **Uneix-te**
- Camp del codi (placeholder): `CODI` · botó al costat: **Entra**
- Nota sota els botons: Crea la partida a l'ordinador del projector. Uneix-te des del mòbil.

### 3. Què és Tankada

- Títol: **Què és Tankada**
- Text: Tankada és un joc de batalla de tancs vist des de dalt, fet en 2h30 al Hackató UAB. La partida es veu sencera al projector. Cada jugador només veu el seu periscopi al mòbil, així que hauràs de mirar la pantalla gran per saber on són els altres. L'últim tanc viu guanya la ronda. Qui arriba primer a 5 rondes, guanya.

### 4. Com es juga (3 passos)

1. **Crea la sala.** Obre Tankada al projector i prem "Crear partida". Sortirà un codi de 4 lletres i un QR.
2. **Entra amb el mòbil.** Escaneja el QR o escriu el codi i el teu nom. Tindràs un tanc del teu color.
3. **Dispara.** Mou-te amb el joystick, prem FOC i fes rebotar les bales a les parets. Que no et toquin.

### 5. Captures

- Títol: **Captures**
- Peu de foto 1 (`screen.png`): La partida al projector, amb el marcador.
- Peu de foto 2 (`phone.png`): El periscopi al mòbil: joystick a l'esquerra, FOC a la dreta.
- Peu de foto 3 (`lobby.png`, opcional): La sala d'espera amb el codi i el QR.

### 6. Tràiler

- Títol: **Mira-ho en 30 segons**
- Text sota el vídeo: Gravat en una partida real amb l'equip.

### 7. Regles

- Títol: **Regles**
- Un impacte i fora. També amb la teva pròpia bala.
- Les bales reboten un cop a les parets.
- Màxim 3 bales teves alhora.
- L'últim viu suma 1 punt. Primer a 5, guanya.
- Si entres a mitja ronda, jugues la següent.

### 8. Com està fet

- Títol: **Com està fet**
- Text: Els mòbils envien els moviments a un servidor Node.js a Render. El servidor calcula la partida 30 vegades per segon i l'envia al projector i als mòbils amb Socket.IO. Tot el codi s'ha escrit en equip amb Claude Code, amb diversos agents d'IA treballant alhora.
- Esquema: **Mòbils → Servidor (Render) → Pantalla**

### 9. Equip i crèdits (peu de pàgina)

- **Fet al Hackató UAB 2026** · TIAE
- Equip: \[noms de l'equip, separats per punts volats\]
- Codi: GitHub · Hackato \[enllaç al repo\]
- Joc original. Nom, art i mapa propis.

### Missatges d'error del camp del codi

- Codi buit o curt: **Escriu el codi de 4 lletres.**
- (La resta d'errors, com sala inexistent o plena, ja els mostra `/play`.)

## Format de la carpeta

La web viu dins de `public/` del repo **Hackato**, al costat de les carpetes del joc. Només has de tocar les línies marcades amb **(web)**.

```text
Hackato/
├─ package.json
├─ CLAUDE.md
├─ server/
│  └─ index.js            # Express + Socket.IO: serveix public/ i les rutes /, /screen, /play
├─ public/
│  ├─ index.html          # la web                                  (web)
│  ├─ landing.css         # estils de la web                        (web)
│  ├─ landing.js          # tancs de fons i camp del codi           (web)
│  ├─ assets/                                                       (web)
│  │  ├─ screen.png       # captura del projector, 1600x900
│  │  ├─ phone.png        # captura del mòbil en horitzontal
│  │  ├─ lobby.png        # sala d'espera (opcional)
│  │  ├─ trailer.mp4      # tràiler, 30 s, menys de 8 MB
│  │  ├─ poster.jpg       # primer fotograma del tràiler
│  │  └─ og.png           # imatge per compartir, 1200x630
│  ├─ shared/
│  │  ├─ colors.js        # els 8 colors (només el llegeixes)
│  │  └─ draw.js          # dibuix de tanc, bala i paret (només el llegeixes)
│  ├─ screen/             # el projector (no el toquis)
│  └─ play/               # el mòbil (no el toquis)
└─ README.md
```

**Com es serveix:** el mateix servidor Express del joc publica tota la carpeta `public/` com a fitxers estàtics. Quan algú obre `https://<la-url>.onrender.com/`, rep `public/index.html`. Per això els enllaços són relatius a l'arrel: `href="/landing.css"`, `src="/assets/screen.png"`, `src="/shared/draw.js"`. No necessites cap servidor propi ni cap ruta nova.

Si el backend encara no té la línia, és aquesta (a `server/index.js`, la posa l'agent backend, no tu):

```js
app.use(express.static(path.join(__dirname, '..', 'public')));
```

**Nota:** `landing.js` no surt a la llista de carpetes del `CLAUDE.md`. Demaneu que l'afegeixin a la part (web), o posa el codi en una etiqueta `<script>` al final de `index.html`.

## Com construir-la, pas a pas

Calcula uns 60-75 minuts per a la web sencera, sense comptar captures ni tràiler. Fes un commit després de cada pas.

1. **Prepara l'entorn.** Clona el repo, fes `npm install` i `npm start`. Obre `http://localhost:3000/`. Si encara no hi ha servidor, obre `public/index.html` directament al navegador: tot es veurà menys els enllaços a `/screen` i `/play`.
2. **Esquelet HTML.** Crea `public/index.html` amb l'estructura de sota. Una `<section>` per bloc, en l'ordre dels textos.
3. **Fonts i colors.** A `landing.css`, enganxa les variables `:root` de la Guia d'estil i importa Russo One i Inter des de Google Fonts al `<head>`.
4. **Barra i hero.** Barra fixa a dalt amb el logo i els dos botons. Hero a pantalla completa (`min-height: 100dvh`), títol gran, frase i els dos botons grans. En mòbil, "Uneix-te" va primer i ocupa tota l'amplada.
5. **Camp del codi.** En prémer "Uneix-te", es mostra el camp de 4 lletres. En enviar, porta a `/play?code=XXXX` (el codi de sota). Així `/play` ja surt amb el codi omplert.
6. **Com es juga.** Tres targetes amb un número gran, una icona SVG senzilla (projector, mòbil, bala) i el text. En mòbil, una sota l'altra. En ordinador, en fila.
7. **Captures i tràiler.** Mentre no tinguis les imatges, deixa caixes grises amb el text "Captura aviat". El vídeo amb `muted loop playsinline controls` i `poster="/assets/poster.jpg"`.
8. **Regles, Com està fet i peu.** Llista curta de regles, l'esquema Mòbils → Servidor → Pantalla amb tres caixes i fletxes, i el peu amb crèdits.
9. **Tancs de fons (opcional, si sobra temps).** Un `<canvas>` darrere el hero amb 3-4 tancs que es mouen a poc a poc. Fes servir els colors de `shared/colors.js` i, si `shared/draw.js` ja existeix, la seva funció per dibuixar el tanc. Opacitat 0,25 perquè no molesti el text.
10. **Prova al mòbil.** A les eines de desenvolupador, mode mòbil de 375 px: res no ha de sortir pels costats. Després, prova-ho al teu mòbil real amb la URL de Render.

### Esquelet de `index.html`

```html
<!doctype html>
<html lang="ca">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Tankada · Batalla de tancs al projector</title>
  <meta name="description" content="Batalla de tancs al projector. El teu mòbil és el comandament.">
  <meta property="og:image" content="/assets/og.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Russo+One&family=Inter:wght@400;600;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/landing.css">
</head>
<body>
  <header class="topbar">
    <a class="logo" href="/">TANKADA</a>
    <nav>
      <a class="btn btn-ghost" href="/screen">Crear partida</a>
      <button class="btn btn-primary" data-join>Uneix-te</button>
    </nav>
  </header>

  <section class="hero">
    <canvas id="bg"></canvas>
    <h1>TANKADA</h1>
    <p class="tagline">Batalla de tancs al projector. El teu mòbil és el comandament.</p>
    <div class="cta">
      <button class="btn btn-primary btn-big" data-join>Uneix-te</button>
      <a class="btn btn-ghost btn-big" href="/screen">Crear partida</a>
    </div>
    <form id="join" class="join" hidden>
      <input id="code" maxlength="4" placeholder="CODI" autocomplete="off" autocapitalize="characters">
      <button class="btn btn-primary">Entra</button>
      <p class="error" id="err"></p>
    </form>
  </section>

  <section id="que-es">…</section>
  <section id="com-es-juga">…</section>
  <section id="captures">…</section>
  <section id="trailer">
    <video src="/assets/trailer.mp4" poster="/assets/poster.jpg" muted loop playsinline controls></video>
  </section>
  <section id="regles">…</section>
  <section id="com-esta-fet">…</section>
  <footer>Fet al Hackató UAB 2026 · TIAE</footer>

  <script src="/shared/colors.js"></script>
  <script src="/landing.js"></script>
</body>
</html>
```

### Camp del codi a `landing.js`

```js
const form = document.getElementById('join');
const input = document.getElementById('code');
const err = document.getElementById('err');

// Qualsevol botó "Uneix-te" mostra el camp i hi posa el focus
document.querySelectorAll('[data-join]').forEach(b => b.addEventListener('click', () => {
  form.hidden = false;
  input.focus();
}));

// Sempre en majúscules i només lletres
input.addEventListener('input', () => {
  input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '');
});

form.addEventListener('submit', e => {
  e.preventDefault();
  if (input.value.length !== 4) { err.textContent = 'Escriu el codi de 4 lletres.'; return; }
  location.href = '/play?code=' + input.value;
});
```

Si vols fer-ho amb Claude Code, el prompt de l'agent **web** ja ho cobreix. Passa-li aquest document sencer com a context perquè faci servir aquests textos i aquesta guia d'estil.

## Captures i tràiler

Fes les captures i el tràiler quan el joc ja funcioni a Render, cap al final. Fins llavors, la web funciona amb les caixes grises.

### Captures

1. **Projector (`screen.png`).** Obre `/screen` a l'ordinador a pantalla completa (F11). Uneix 3-4 mòbils i comença una partida. Fes la captura quan hi hagi bales a l'aire. Windows: `Win+Shift+S`. Mac: `Cmd+Shift+4`. Retalla-la a 1600x900.
2. **Sense mòbils (alternativa ràpida).** Obre `/screen?fake=1`: mostra una partida amb dades falses i ja serveix per a la captura.
3. **Mòbil (`phone.png`).** Al mòbil en horitzontal, dins d'una partida. Android: botó de bloqueig + volum avall. iPhone: botó lateral + volum amunt. Ha de sortir el periscopi, el joystick i el botó FOC.
4. **Sala d'espera (`lobby.png`, opcional).** `/screen` abans de començar, amb el codi, el QR i 3 noms a la llista.
5. **Optimitza.** Passa-les per [squoosh.app](https://squoosh.app) i deixa cada imatge per sota de 300 KB. Desa-les a `public/assets/` amb aquests noms exactes.

### Tràiler de 30 segons

Grava'l en una partida real de l'equip. Necessites dues gravacions alhora: la pantalla de l'ordinador i un mòbil gravat per un altre company.

1. **Grava la pantalla.** Windows: `Win+Alt+R` (Xbox Game Bar) o OBS. Mac: `Cmd+Shift+5`. Grava 2-3 minuts de partida.
2. **Grava les mans.** Un company grava amb el seu mòbil les mans d'algú jugant, amb el projector de fons.
3. **Munta'l.** Amb CapCut, Clipchamp (ve amb Windows) o iMovie. Aquest guió de 30 s:
   1. 0-3 s: text **TANKADA** sobre fons fosc #14161a.
   2. 3-8 s: algú escaneja el QR de la pantalla.
   3. 8-20 s: partida al projector, tallant a les mans amb el mòbil un parell de cops.
   4. 20-26 s: un tanc explota i surt "X guanya la ronda".
   5. 26-30 s: text **El teu mòbil és el comandament.** i la URL.
4. **Exporta.** MP4, 1280x720, 30 fps, sense àudio o amb àudio fluix (a la web es reprodueix silenciat). Ha de pesar menys de 8 MB.
5. **Pòster.** Fes una captura d'un bon fotograma i desa-la com `poster.jpg`.

Si no hi ha temps per al vídeo, una alternativa: grava 6 segons de partida i converteix-los en GIF amb [ezgif.com](https://ezgif.com). Posa'l en lloc del `<video>`.

## Guia d'estil

La web ha de semblar una pantalla més del joc: fons fosc, terra verd militar, parets de sorra i un groc d'accent. Estil pla, tipus pictograma militar, sense degradats ni ombres suaus.

### Colors

| Paper | Color | On es fa servir a la web |
| --- | --- | --- |
| Fons | `#14161a` | Fons de tota la pàgina |
| Terra | `#2e3a2a` | Fons de seccions alternes i de targetes, amb quadrícula subtil |
| Paret | `#c9b48a` | Vores de targetes, separadors, l'esquema "Com està fet" |
| Accent | `#ffcc33` | Botó principal "Uneix-te", números dels passos, enllaços |
| Text | `#f2efe6` | Text principal (afegit per a la web) |
| Text suau | `#9aa0a6` | Subtítols, peus de foto, crèdits (afegit per a la web) |

Els 8 colors dels tancs, en aquest ordre: `#e6194b` vermell, `#3cb44b` verd, `#4363d8` blau, `#ffe119` groc, `#f58231` taronja, `#911eb4` lila, `#42d4f4` cian, `#f032e6` rosa. Fes-los servir només per als tancs decoratius i per a petits detalls (un punt de color a cada pas), mai per a text.

### Variables CSS (enganxa-les a dalt de `landing.css`)

```css
:root {
  --bg: #14161a;
  --ground: #2e3a2a;
  --wall: #c9b48a;
  --accent: #ffcc33;
  --text: #f2efe6;
  --muted: #9aa0a6;
  --radius: 6px;
  --font-title: 'Russo One', system-ui, sans-serif;
  --font-body: 'Inter', system-ui, sans-serif;
}
body { margin: 0; background: var(--bg); color: var(--text); font-family: var(--font-body); }
h1, h2, h3, .logo, .btn { font-family: var(--font-title); letter-spacing: .02em; }
/* Quadrícula del terra, com el mapa del joc (rajoles de 40 px) */
.ground {
  background-color: var(--ground);
  background-image:
    linear-gradient(rgba(0,0,0,.18) 1px, transparent 1px),
    linear-gradient(90deg, rgba(0,0,0,.18) 1px, transparent 1px);
  background-size: 40px 40px;
}
```

### Tipografia

| Ús | Font | Mida (mòbil → ordinador) |
| --- | --- | --- |
| Logo TANKADA al hero | Russo One, majúscules | 56 px → 112 px |
| Títols de secció | Russo One | 28 px → 40 px |
| Botons | Russo One, majúscules | 18 px → 20 px |
| Text | Inter 400, interlineat 1,5 | 16 px → 18 px |
| Peus de foto i crèdits | Inter 400, color suau | 14 px |

### Elements d'interfície

- **Botó principal:** fons `--accent`, text `--bg`, cantonades de 6 px, 52 px d'alçada mínima (que es pugui tocar amb el dit), vora inferior de 3 px més fosca (`#c99f1a`) per fer efecte de botó físic. En prémer, baixa 2 px.
- **Botó secundari:** transparent, vora de 2 px `--wall`, text `--wall`.
- **Targetes:** fons `.ground`, vora de 2 px `--wall`, cantonades de 6 px, 24 px de marge interior.
- **Camp del codi:** fons `--bg`, vora de 2 px `--accent`, text en Russo One de 32 px, centrat, espaiat de lletres ampli (`letter-spacing: .3em`), com el codi gran de `/screen`.
- **Icones:** SVG d'un sol color (`--wall` o `--accent`), de traç gruixut (3 px), estil pictograma. Res de fotos d'estoc ni emojis.
- **Imatges:** vora de 2 px `--wall` i cantonades de 6 px, com si fossin pantalles del joc.
- **Moviment:** com a molt, els tancs del fons i el botó que baixa en prémer. Respecta `prefers-reduced-motion` (atura el canvas).
- **Amplada:** contingut a 1080 px de màxim, centrat, amb 16 px de marge lateral al mòbil.

### To dels textos

- Tot en català.
- Curt i en imperatiu: "Escaneja", "Dispara", "Uneix-te".
- Frases de menys de 15 paraules.
- Directe i una mica jugués, sense exclamacions en excés ni emojis.
- Els mateixos noms que el joc: "sala", "codi", "ronda", "periscopi", "FOC", "Eliminat".

## Checklist abans de presentar

- [ ] "Crear partida" obre `/screen` i surt el codi
- [ ] "Uneix-te" + codi porta a `/play?code=XXXX` amb el codi omplert
- [ ] El codi es posa en majúscules sol i avisa si no té 4 lletres
- [ ] Es veu bé en un mòbil de 375 px, sense desplaçament lateral
- [ ] Russo One i Inter es carreguen (no surt la font per defecte)
- [ ] Les captures i el tràiler carreguen des de `/assets/` a la URL de Render
- [ ] El vídeo es reprodueix a l'iPhone (cal `muted` i `playsinline`)
- [ ] Cap error a la consola del navegador
- [ ] Noms de l'equip i enllaç al repo Hackato al peu
- [ ] Commit i push a `main`, i Render ha desplegat la versió nova
