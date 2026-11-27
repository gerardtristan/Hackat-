# Turbo Kart · mode pantalla general

Joc de karts 3D multijugador JA ACABAT (Node.js + Express 4 + ws a `server.js`; Three.js 0.160 servit des de `node_modules` a `/vendor/three`; client a `public/`). Afegim un MODE PROJECTOR: `/screen` crea la sala, mostra codi + QR i retransmet la cursa amb càmeres. Els mòbils juguen EXACTAMENT com ara.

## Muntatge
- Turbo Kart es serveix a /kart dins del servidor de Tankada; el WebSocket del kart és qualsevol upgrade que no sigui /socket.io.
- `server.js` exporta `mount(app, server, base='/kart')`; executat directament (`npm start` a turbo-kart/) munta a l'arrel (base '').
- Tankada: `server/index.js` fa `require('../turbo-kart/server').mount(app, server)` i Socket.IO té `destroyUpgrade: false`. Three.js a `/vendor/three` (arrel). Rutes: /kart/, /kart/screen, /kart/play?code=X (302 a /kart/?sala=X), /kart/qr.svg, /kart/health.
- La pantalla fa servir rutes relatives (QR a `new URL('play?code=X', location.href)`).

## REGLA SAGRADA: NO MODIFIQUIS EL JOC
- PROHIBIT canviar `public/index.html`, `public/game.js`, `public/style.css` i qualsevol fitxer de `public/js/`. Ni regles, ni física, ni controls, ni HUD del mòbil.
- `tests/protegits.sha256` guarda els sha256; `tests/protegits.test.js` ho comprova (`npm test`).
- `server.js` només rep canvis ADDITIUS: per als jugadors, mateixos missatges, mateixes regles, mínim de 2 jugadors i anti-trampes iguals.
- Si et sembla que cal tocar un fitxer protegit, troba una alternativa a fora (copia la lògica a un fitxer nou) i explica-ho a l'informe.

## Protocol existent (no el canviïs)
Client -> servidor: `create {name,color,model,char}`, `join {code,...}`, `start`, `state {x,y,z,rot,speed,steer,drift,boost,spin,shield,air,glide,trick,vy,falling,held,passed,frac}` (20/s), `setTrack {track}`, `fx {ev,...}`, `backToLobby`, `ping`.
Servidor -> client: `hello {id}`, `joined {code,id}`, `error {msg}`, `lobby {code,hostId,state,track,players:[{id,name,color,slot,model,char}]}`, `countdown {ms,track,players}`, `go`, `snap {players:[...],ranking:[ids]}` (20/s), `fx {ev,from,...}`, `finish {id,name,time}`, `left {id,name}`, `results {ranking:[{id,name,color,time}]}`.
Constants: LAPS 3, CHECKPOINTS 20, MAX_PLAYERS 10, 5 circuits, compte enrere 4000 ms.

## Protocol NOU (additiu)
- `watch {code?}` (pantalla -> servidor). Sense code: crea una sala buida (`players` buit, `hostId` null, `state` 'lobby', `track` 0) i hi registra la connexió com a ESPECTADOR. Amb code: s'hi enganxa com a espectador (si no existeix: `error {msg}`). Resposta: `watching {code}` i tot seguit `lobby` (lobbyInfo).
- `room.spectators` = Set de ws. NO són jugadors: no compten per a MAX_PLAYERS, rànquing, mínim de 2 ni checkEnd.
- `broadcast()`, el `snap` del bucle i el reenviament de `fx` arriben també als espectadors. Cada `lobby` també.
- Un espectador pot enviar `setTrack`, `start` i `backToLobby` amb les mateixes condicions que l'amfitrió (estat, mínim 2 jugadors...). L'amfitrió del mòbil continua podent fer-ho.
- La sala NO s'esborra mentre hi hagi un espectador connectat; s'esborra quan no queden ni jugadors ni espectadors. Si el primer jugador entra en una sala creada per la pantalla, és l'amfitrió com sempre.
- `snap.players[i].passed` (enter, camp nou; els mòbils l'ignoren). Volta = `min(3, floor(passed/20)+1)`.
- Rutes: `GET /screen` -> `public/screen.html`. `GET /play?code=ABCD` -> 302 a `/?sala=ABCD` (el joc del mòbil no canvia). `GET /qr.svg?text=URL` -> SVG (paquet npm `qrcode`), només URLs del mateix host (si no, 400). `/health` es manté.

## Pantalla /screen (fitxers nous)
- `public/screen.html`, `public/screen.css` (agent pantalla-ui), `public/screen/ui.js` (pantalla-ui), `public/screen.js` (pantalla-3d).
- `screen.js` és el mòdul d'entrada: WebSocket, escena 3D, karts, interpolació, objectes, càmeres i tecles de càmera. Importa els mòduls del joc sense modificar-los (`./js/tracks.js`, `./js/world.js`, `./js/kart.js`, `./js/fx.js`, `./js/items.js`) i la UI de `./screen/ui.js`.
- Mateix importmap que `index.html`. Canvas `<canvas id="view">` a pantalla completa darrere de la UI.

### API interna `public/screen/ui.js` (contracte entre pantalla-3d i pantalla-ui)
```js
initUI({ onStart(), onSetTrack(i), onBackToLobby(), onFollow(id) })  // la UI crida aquests callbacks; screen.js envia els missatges
setStatus(text|null)            // "Connectant…" / errors; null amaga
showLobby(m)                    // m = missatge lobby {code,state,track,players}; codi enorme, QR a /qr.svg?text=<origin>/play?code=CODE,
                                // pilots (color, nom, MODELS[model].name, CHARACTERS[char].name), selector dels 5 TRACKS, botó "Començar cursa" (actiu amb >=2)
showRace(code, track)           // passa a la vista de cursa; track = objecte de buildTrack (per al minimapa: pts, bounds)
setCountdown(text|null)         // "3","2","1","YA!" gran; null amaga
updateHud(rows)                 // rows en ordre de posició: [{id,name,color,lap,held,finished}] (held: '' | 'turbo'|'missile'|'ball'|'oil'|'shield')
drawMinimap(dots)               // [{x,z,color}] coordenades del món
setCameraLabel(text)            // "CÀMERA: Corba 3 · Auto" | "Seguint: Leo" | "CÀMERA: Aèria"
notify(text)                    // avís temporal (finish, left)
showResults(ranking, code)      // ranking del missatge results; podi 🥇🥈🥉 + temps, botó "Tornar a la sala", QR
```

### Càmeres (screen.js)
- AUTO (defecte): realitzador de TV. Corbes = màxims locals de curvatura de `track.pts` separats >= 60 mostres. Càmera fixa a l'exterior de cada corba, a 8–14 m d'alçada i a `track.WALL + 8–12` m del centre, mirant l'àpex i seguint suaument els karts. Tria la corba amb la lluita pel lideratge (o el grup més gran), pla mínim 3 s, tall en sec. A rectes llargues sense corba a prop: persecució del líder.
- SEGUIR: 3a persona amb la fórmula d'`updateCamera()` del joc (inclòs l'antimur). Tecles 1–9, 0 (desè), ←/→, o clic al nom.
- AÈRIA (V): tot el circuit. A = auto, C = següent càmera de corba manual, F = pantalla completa.

## Com treballem
- Textos de la pantalla en català, curts. Codi curt i llegible, comentaris breus en català.
- Toca només els teus fitxers. No facis commits (els fa el pilot).
- Proves: `npm test` (node:test a `tests/`). Playwright global (`NODE_PATH=$(npm root -g)`), Chromium ja instal·lat.
- Informe final de 6 línies: fitxers, què fa, missatges que envia i rep, com provar-ho, dubtes.
