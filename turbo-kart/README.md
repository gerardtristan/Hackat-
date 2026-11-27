# 🏎️ Turbo Kart Online

Joc de karts 3D **multijugador en línia i en temps real**. De 2 a 10 jugadors, cadascun des del seu dispositiu (ordinador o mòbil).

## Com compleix el repte

| Requisit | Com es compleix |
|---|---|
| **01 · Multijugador** | Sales de 2 a 10 jugadors amb codi de 4 lletres. Cadascú juga des del seu dispositiu. |
| **02 · En línia i en temps real** | WebSockets: cada jugador envia la seva posició 20 cops/s i el servidor la reenvia a tots. No cal recarregar la pàgina. |
| **03 · Publicat** | Desplegat a Render.com amb URL pública `https://…onrender.com`. Té controls tàctils per al mòbil. |
| **04 · Tecnologia** | **Backend**: Node.js + Express + `ws` (`server.js`). **Frontend**: HTML, CSS i JavaScript amb Three.js (`public/`). |

## Arquitectura

```
 Navegador A ──WebSocket──┐
                          ├──► server.js (Node.js) ── sales, compte enrere, voltes,
 Navegador B ──WebSocket──┘                           classificació, resultats
```

- **El servidor** és qui mana: crea les sales, decideix quan comença la cursa, compta els punts de control (no et deixa saltar-te'n cap), calcula la classificació i dóna els temps finals.
- **El client** (`public/game.js` + `public/js/`: `tracks.js` circuits, `world.js` escenaris, `kart.js` física, `items.js` objectes, `ai.js` bots, `fx.js` partícules) dibuixa el món en 3D, llegeix el teclat o la pantalla tàctil i mou el kart propi. Els karts dels altres es mouen suaument (interpolació) amb les dades del servidor.

## Contingut del joc

- **4 models de kart** (Clásico, Fórmula, Buggy i Cohete) amb estadístiques pròpies (velocitat, acceleració, maneig) i previsualització 3D al menú.
- **Rampes i buit**: salts on pots fer un **truc** (prem derrapada a l'aire → turbo en aterrar). Després de la rampa blava hi ha un **abisme** sense pista que només es pot creuar planant amb l'**ala delta** (amb anelles de turbo a l'aire). Algunes corbes tenen un **precipici** a l'exterior en lloc de mur: si caus, un rescat et torna a la pista.
- **Pilots amb cara**: 6 personatges (Leo, Sofía, Kenji, Amara, Max, Bruno) amb ulls que parpellegen, cara d'ensurt quan reben un cop, pentinats diferents i bufanda al vent.
- **Rendiment**: les peces de cada kart es fusionen en 4 materials compartits (≈-40/-70 % de crides de dibuix), menys detall als karts llunyans i **qualitat adaptativa** (si baixen els FPS, redueix resolució, bloom i ombres automàticament).
- **5 circuits** (2–2,5 km, amb forquilles i xicanes) amb temàtica pròpia: Valle Verde (bosc), Dunas Doradas (desert al capvespre), Pico Helado (neu que cau), Neón City (ciutat de nit amb neons) i Volcán Infernal (lava i brases). L'amfitrió tria el circuit a la sala.
- **Objectes** a les caixes "?": ⚡ turbo, 🚀 míssil teledirigit (persegueix el de davant), 🟢 bola que rebota als murs, 🛢️ taca d'oli i 🛡️ escut. Els últims reben objectes més potents.
- **Col·lisions**: murs a tots dos costats del circuit (rebot i pèrdua de velocitat), xocs entre karts i la càmera no travessa els murs.
- **Gràfics**: il·luminació i ombres en temps real, reflexos, bloom (neons, lava, turbos), partícules (espurnes de derrapada, fum, explosions, neu, brases).
- **So** sintetitzat amb Web Audio: motor amb marxes (les revolucions pugen i cauen en canviar), petards del tub d'escapament, derrapada de pneumàtics, grava, vent, turbo i motors dels rivals propers.
- **HUD**: classificació en directe (fins a 10), caixa d'objecte gran amb ruleta i explicació, avís de míssil, registre d'impactes, temps per volta i velocímetre.
- **Mode pràctica** sense servidor contra 1–9 bots amb IA (segueixen la traçada, derrapen, agafen caixes i fan servir objectes).

### Com se sincronitzen els objectes en línia
Cada dispositiu simula els projectils. Qui decideix si un objecte t'ha tocat és el teu propi dispositiu (és qui sap on és el teu kart de veritat); aleshores avisa el servidor i aquest ho reenvia a la resta perquè l'objecte desaparegui a totes les pantalles.

## Controls

- **Teclat**: ↑ ↓ ← → o WASD · **ESPAI** derrapar (deixa-ho anar per obtenir un turbo) · **E** fer servir l'objecte · **R** recol·locar el kart
- **Mòbil**: joystick analògic (apareix on poses el polze, a la meitat esquerra: gira, amunt accelera, avall frena) + botons GAS · FRENO · DERRAPE · objecte · ↺
- **Comandament** (Xbox/PlayStation): stick esquerre direcció · RT/A gas · LT/B fre · RB/X derrapada · LB/Y objecte

## Executar-ho al teu ordinador

```bash
npm install
npm start
# Obre http://localhost:3000
```

## Publicar-ho a internet (Render, gratuït)

1. Puja aquesta carpeta a un repositori de GitHub (sense `node_modules`).
2. A https://render.com → **New → Web Service** → connecta el repositori.
3. Configuració: **Runtime** Node · **Build Command** `npm install` · **Start Command** `npm start` · **Instance type** Free.
4. Clica **Deploy**. En 2-3 minuts tindràs una URL pública.

> Avís: al pla gratuït el servidor "s'adorm" després de 15 min sense visites i la primera càrrega pot trigar uns 50 s. Obre la URL uns minuts abans de la presentació.
