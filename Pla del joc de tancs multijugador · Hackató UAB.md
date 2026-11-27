# Pla del joc de tancs multijugador · Hackató UAB

Nov 27, 2026 · @Gerard Tristan i Bisellach

## El joc en una frase

**Tankada** (nom provisional) és un joc arcade de tancs vist des de dalt: la pantalla gran (projector) mostra el mapa sencer i cada jugador condueix el seu tanc des del mòbil, que fa de comandament amb un "periscopi". L'últim tanc viu guanya la ronda; el primer a 5 rondes guanya la partida.

- **Repte del hackató:** joc multijugador en línia i en temps real, URL pública, backend + frontend, fet amb IA, en 2h30 (uns 2h reals de desenvolupament). Després, 1h30 de presentacions amb demo en directe.
- **Principi rector:** un joc petit i acabat val més que un de gran a mitges. Tot el que no sigui imprescindible espera fins que el bàsic funcioni desplegat.
- **Original:** inspirat en la mecànica dels jocs de tancs arcade, però amb nom, art i estil propis.
- **Peces:** el servidor (Node.js + Socket.IO a Render), la pantalla `/screen`, el comandament `/play`, i a més la web de presentació a `/` que fa un altre company.

## Funcionalitats

La columna Prioritat mana: **P0** ha d'estar desplegat i jugable a 1h45; **P1** només si P0 ja funciona; **P2** és per si sobra temps.

| Prioritat | Funcionalitat | Peça | Detall |
| --- | --- | --- | --- |
| P0 | Crear sala | Servidor + pantalla | `/screen` crea sala, mostra codi de 4 lletres i QR cap a `/play?code=XXXX` |
| P0 | Unir-se | Mòbil | Codi + nom; el servidor assigna un dels 8 colors fixos |
| P0 | 2 a 8 jugadors | Servidor | "Sala plena" a partir del 9è; qui entra a mitja ronda espera la següent |
| P0 | Moviment del tanc | Servidor | Joystick: girar i avançar; col·lisió amb parets i altres tancs |
| P0 | Disparar | Servidor | La bala surt cap on mira el canó, màxim 3 bales vives per tanc, 1 impacte mata |
| P0 | Rebot | Servidor | Cada bala rebota 1 cop a les parets i desapareix al segon xoc |
| P0 | Rondes i marcador | Servidor + pantalla | L'últim viu suma 1; primer a 5 guanya; botó "Tornar a jugar" |
| P0 | Mapa fix | Servidor + pantalla | Un sol mapa de rajoles (p. ex. 24×14) que cap al projector 16:9 |
| P0 | Vista general | Pantalla | Canvas amb tot el mapa, tancs, bales, noms i marcador |
| P0 | Comandament | Mòbil | Horitzontal, joystick a l'esquerra, botó de foc a la dreta, sense zoom ni scroll |
| P1 | Periscopi | Mòbil | Cercle central amb vista local centrada al tanc, rotada perquè el canó apunti amunt, amb punt de mira |
| P1 | Reconnexió | Servidor + mòbil | Si cau la connexió, tornar a entrar amb el mateix nom recupera tanc i punts |
| P1 | Vibració | Mòbil | `navigator.vibrate` en morir o rebre impacte (no funciona a iOS) |
| P1 | Compte enrere | Pantalla | 3-2-1 abans de cada ronda i rètol del guanyador |
| P1 | Web de presentació | Web | Landing a `/` amb "Crear partida" i "Unir-se" (vegeu secció pròpia) |
| P2 | Mines | Servidor | Botó secundari, 1 mina per tanc, s'activa als 2 s |
| P2 | So | Pantalla | Trets i explosions només a la pantalla gran |
| P2 | Efectes | Pantalla | Explosió, rastre de cadenes, sacsejada |
| P2 | Diversos mapes | Servidor | Rotar mapa a cada ronda |

## Arquitectura i protocol

El servidor és l'únic que decideix: simula la partida a 30 ticks/s, els mòbils només envien l'estat dels controls quan canvia, i el servidor emet l'estat compacte a la sala a cada tick. Un sol servei Node a Render serveix la web, la pantalla i el comandament, i obre el Socket.IO.

&#91;embedded content: arquitectura · 4 peces, 1 servidor\]

### Esdeveniments Socket.IO

| Direcció | Esdeveniment | Contingut | Quan |
| --- | --- | --- | --- |
| pantalla → servidor | `screen:create` | — | En obrir `/screen` |
| servidor → pantalla | `room:created` | `{ code }` | Resposta: pintar codi i QR |
| mòbil → servidor | `player:join` | `{ code, name }` | Formulari d'entrada |
| servidor → mòbil | `join:ok` | `{ id, color, waiting }` | Entrada acceptada (o en espera de ronda) |
| servidor → mòbil | `join:error` | `{ reason: "no_room" \| "full" \| "name_taken" }` | Entrada rebutjada |
| servidor → sala | `lobby` | `{ players: [{ id, name, color, score, connected }] }` | Algu entra, surt o es reconnecta |
| pantalla → servidor | `game:start` | — | Botó "Començar" (mínim 2 jugadors) |
| mòbil → servidor | `input` | `{ turn: -1..1, move: -1..1, fire: bool }` | Només quan canvia (màx. \~20/s) |
| servidor → sala | `state` | estat compacte (a sota) | Cada tick, 30/s |
| servidor → sala | `event` | `{ type: "hit" \| "round_end" \| "game_over", ... }` | Moments puntuals (vibració, rètols) |
| pantalla → servidor | `game:restart` | — | "Tornar a jugar" |

El `fire` el tracta el servidor com a flanc: dispara quan passa de `false` a `true`, si el tanc té menys de 3 bales vives.

### Format de l'estat

Arrays curts en lloc d'objectes per enviar menys bytes. El mapa s'envia un sol cop a `game:start`, no a cada tick.

```js
// state (cada tick)
{
  t: 1234,                       // número de tick
  p: [[id, x, y, angle, alive], ...],   // tancs; x,y en píxels del mapa, angle en radians
  b: [[x, y], ...],              // bales
  s: "playing"                   // "lobby" | "countdown" | "playing" | "round_end" | "game_over"
}

// map (un cop)
{ w: 24, h: 14, tile: 40, walls: ["111111...", "1000...", ...] }  // 1 = paret
```

### Decisions clau

- **Unitats:** mapa de 24×14 rajoles de 40 px (960×560). La pantalla i el periscopi escalen aquest món al seu canvas.
- **Física simple:** tanc = cercle de radi 14 contra rajoles; bala = punt, rebot invertint vx o vy segons la cara tocada.
- **Sales:** un `Map` en memòria `rooms[code]`; sense base de dades. Si Render reinicia, es perden, i no passa res.
- **Reconnexió:** el jugador es guarda per nom dins la sala; si arriba un `player:join` amb un nom d'un jugador desconnectat, es reassigna el socket.
- **Interpolació (P2):** si es veu a salts, la pantalla interpola entre els dos últims estats.

## Estructura de carpetes

Un sol repositori Git compartit; cada persona toca sobretot la seva carpeta, així hi ha pocs conflictes. Sense bundler ni framework: HTML, CSS i JS pla servits per Express.

```text
tankada/
├─ package.json          # express, socket.io; "start": "node server/index.js"
├─ server/
│  ├─ index.js           # Express + Socket.IO, rutes /, /screen, /play     (backend)
│  ├─ rooms.js           # crear sala, unir-se, reconnexió, sala plena     (backend)
│  ├─ game.js            # bucle 30 Hz, física, bales, rondes             (backend)
│  └─ map.js             # mapa fix en text                               (backend)
├─ public/
│  ├─ index.html         # web de presentació                             (web)
│  ├─ landing.css
│  ├─ assets/            # logo, captures, tràiler .mp4/.gif, sprites
│  ├─ shared/
│  │  ├─ colors.js       # els 8 colors (els fan servir tots)
│  │  └─ draw.js         # dibuixar tanc, bala, paret (pantalla + periscopi)
│  ├─ screen/
│  │  ├─ index.html      # pantalla gran                                  (pantalla)
│  │  └─ screen.js
│  └─ play/
│     ├─ index.html      # comandament mòbil                             (mòbil)
│     └─ play.js
└─ README.md             # URL, com executar, prompts que han funcionat
```

- `npm start` en local; `PORT` ve de l'entorn (Render el posa).
- El QR es genera al navegador amb una llibreria via CDN (p. ex. `qrcode` de cdnjs), no cal servidor.
- `shared/draw.js` és la clau perquè la pantalla, el periscopi i les captures de la web es vegin igual.

## Web de presentació

La web viu a `/` del mateix servidor, així hi ha una sola URL per a tot. La primera pantalla ha de tenir els dos botons; la resta és per convencer i explicar.

### Seccions, en ordre

1. **Portada (hero):** logo Tankada, una línia ("Batalla de tancs al projector. El teu mòbil és el comandament."), botons grans **Crear partida** → `/screen` i **Unir-se** → `/play`. Al fons, el tràiler en bucle sense so o una captura animada.
2. **Com es juga, en 3 passos:** obre la pantalla gran · escaneja el QR amb el mòbil · l'últim tanc viu guanya.
3. **Captures:** la pantalla gran amb 4-8 tancs i el mòbil amb el periscopi, una al costat de l'altra.
4. **Tràiler:** vídeo de 20-30 s gravat de la partida real (fins a tenir-lo, un GIF o captures).
5. **Regles ràpides:** 2-8 jugadors, 1 impacte mata, les bales reboten un cop, màxim 3 bales, primer a 5 guanya.
6. **Com està fet:** esquema senzill de l'arquitectura i les eines d'IA (serveix també per a la presentació).
7. **Peu:** noms de l'equip, hackató UAB 2026, enllaç al repositori.

### Guia d'estil (compartida amb el joc)

| Element | Valor |
| --- | --- |
| Fons | Gris quasi negre `#14161a`, com l'entorn del periscopi |
| Terra del mapa | Verd oliva fosc `#2e3a2a` amb quadrícula subtil |
| Parets | Sorra `#c9b48a` amb vora fosca |
| Accent / botons | Groc senyal `#ffcc33` sobre text fosc |
| 8 colors de tanc | `#e6194b` vermell, `#3cb44b` verd, `#4363d8` blau, `#ffe119` groc, `#f58231` taronja, `#911eb4` lila, `#42d4f4` cian, `#f032e6` rosa |
| Tipografia títols | Google Fonts "Black Ops One" o "Russo One" |
| Tipografia text | "Inter" o la del sistema |
| Formes | Cantonades poc arrodonides (6 px), contorns de 2 px, estil pla tipus pictograma militar |
| To del text | Curt, en català, imperatiu: "Crea", "Uneix-te", "Dispara" |

Els colors van a `public/shared/colors.js` i a variables CSS (`--bg`, `--accent`...). La pantalla, el mòbil i la web fan servir els mateixos.

### Integració

- **Crear partida** obre `/screen` (pensat per a l'ordinador del projector).
- **Unir-se** obre `/play`; si la URL porta `?code=ABCD` (ve del QR), el codi ja surt omplert.
- En mòbil, la portada pot destacar "Unir-se" i en ordinador "Crear partida".
- **Captures i tràiler:** cap a 1h50, quan el joc funcioni, el responsable de la web grava 20-30 s de partida real a la pantalla gran i en treu 2-3 captures. Fins llavors fa servir una maqueta dibuixada amb els mateixos colors.
- La web no depèn del joc: es pot desenvolupar en paral·lel des del minut 15 i només cal enllaçar les dues rutes.

## Rols de l'equip

Cinc rols; amb menys gent se n'ajunten dos. El backend és el camí crític: tothom depèn del protocol de la secció anterior, que es pacta als primers 15 minuts i no es canvia sense avisar.

| Rol | Responsable | Fa | Lliura |
| --- | --- | --- | --- |
| Backend |  | Sales, entrada, bucle 30 Hz, física, bales, rondes, reconnexió | `server/` |
| Pantalla gran |  | Codi + QR, sala d'espera, canvas del mapa, marcador, rètols, `shared/draw.js` | `public/screen/` |
| Comandament mòbil |  | Formulari, joystick, botó de foc, periscopi, vibració, bloqueig de zoom | `public/play/` |
| Web de presentació |  | Landing, guia d'estil, captures, tràiler | `public/index.html`, `assets/` |
| Desplegament + presentació |  | Repo, Render, proves amb mòbils reals, recull de prompts, diapositives, guia de la demo | URL pública, presentació |

**Si sou 4:** desplegament + presentació ho assumeix la persona de la web. **Si sou 3:** pantalla i web junts, i el mòbil fa també el desplegament. **Si sou 6:** un segon backend per a física i bales, separat de sales i rondes.

## Cronograma de les 2h30

Quatre controls marquen si anem bé: **hola món desplegat a 0:30**, **dos dispositius sincronitzats a 0:50**, **joc jugable desplegat a 1:45** i **codi congelat a 2:15**. Si un control falla, es retalla abast (es baixa a P0), no es desplaça el següent.

| Temps | Backend | Pantalla | Mòbil | Web | Desplegament + presentació |
| --- | --- | --- | --- | --- | --- |
| 0:00–0:15 | Tots junts: llegir aquest pla, repartir rols, tancar nom del joc, colors i protocol |  |  |  |  |
| 0:15–0:30 | Esquelet Express + Socket.IO, rutes `/`, `/screen`, `/play` | Pàgina amb canvas buit i connexió socket | Pàgina horitzontal, bloqueig de zoom, connexió socket | Estructura HTML de la landing i paleta | Repo GitHub, servei a Render connectat al repo |
| **0:30** | **Control 1: hola món a la URL pública, obert des d'un mòbil** |  |  |  |  |
| 0:30–0:50 | `screen:create`, `player:join`, `lobby`, codis de sala | Codi + QR + llista de jugadors amb color | Formulari codi + nom, missatges d'error | Hero amb els dos botons, "Com es juga" | Prova amb 2-3 mòbils; comença el doc de prompts |
| **0:50** | **Control 2: dos mòbils entren i surten a la pantalla en directe** |  |  |  |  |
| 0:50–1:20 | Bucle 30 Hz, moviment, col·lisió amb parets, emetre `state` | Dibuixar mapa i tancs des de `state` | Joystick + botó de foc, enviar `input` | Seccions de regles i "Com està fet" | Desplegaments freqüents; prova de latència amb la wifi de la uni |
| **1:20** | **Control 3 (intern): els tancs es mouen a la pantalla des dels mòbils** |  |  |  |  |
| 1:20–1:45 | Bales, rebot, 3 bales, mort, rondes, marcador, primer a 5 | Bales, marcador, rètol de ronda i guanyador, "Tornar a jugar" | Estat viu/mort, pantalla d'espera | Maqueta de captures amb la guia d'estil | Esquelet de la presentació |
| **1:45** | **Control 4: partida completa jugable a la URL pública** |  |  |  |  |
| 1:45–2:05 | Reconnexió, sala plena, espera a mitja ronda | Compte enrere 3-2-1 | Periscopi (P1) i vibració | Gravar tràiler i captures reals, posar-los a la web | Checklist de proves amb 4+ mòbils |
| 2:05–2:15 | Només correccions d'errors | Només correccions | Només correccions | Polir textos | Assaig de la demo |
| **2:15** | **Codi congelat: últim desplegament, ningú fa push sense avisar** |  |  |  |  |
| 2:15–2:30 | Tots: assaig de la presentació, repartir qui explica què, tenir la URL oberta |  |  |  |  |

## Checklist de proves

Tot es prova a la URL pública i amb mòbils reals (almenys un Android i un iPhone), no només a localhost.

**Connexió i sales**

- [ ] La URL pública carrega en HTTPS des d'un mòbil amb dades i amb la wifi de la uni
- [ ] `/screen` mostra un codi i el QR porta a `/play?code=...` amb el codi omplert
- [ ] Codi inexistent mostra error; nom repetit mostra error
- [ ] El 9è jugador veu "Sala plena"
- [ ] Qui entra a mitja ronda espera i juga a la següent
- [ ] Tancar i reobrir el navegador del mòbil amb el mateix nom recupera tanc, color i punts

**Joc**

- [ ] El tanc gira i avança amb el joystick; no travessa parets
- [ ] La bala surt cap on mira el canó, rebota un cop i desapareix al segon
- [ ] No es poden tenir més de 3 bales vives; mantenir premut no dispara en ràfega
- [ ] Un impacte mata (també la teva pròpia bala rebotada)
- [ ] L'últim viu suma 1; amb 5 es mostra el guanyador; "Tornar a jugar" reinicia marcador
- [ ] Partida de 8 mòbils durant 3 minuts sense talls visibles

**Mòbil**

- [ ] Doble toc i pessic no fan zoom; la pàgina no fa scroll ni rebota
- [ ] En vertical demana girar el mòbil
- [ ] Joystick i foc funcionen alhora (multitouch)
- [ ] El periscopi gira amb el tanc i el canó sempre apunta amunt
- [ ] Vibra en morir (Android)

**Web**

- [ ] Els dos botons funcionen en mòbil i ordinador
- [ ] Captures i tràiler carreguen ràpid i es veuen bé en mòbil

## Riscos i mitigacions

| Risc | Efecte | Mitigació |
| --- | --- | --- |
| Render s'adorm (pla gratuït) | La demo triga \~1 min a arrencar | Obrir la URL 5 minuts abans de presentar i deixar `/screen` obert |
| Latència de la wifi de la uni | Controls amb retard | Enviar `input` només quan canvia, estat compacte, 30 Hz; pla B: compartir dades del mòbil |
| Desplegament tard | No hi ha URL a l'hora de la demo | Hola món desplegat a 0:30 i desplegar a cada fita, no al final |
| Zoom i scroll al mòbil | El joc es mou o s'amplia en tocar | `user-scalable=no`, `touch-action: none`, `overscroll-behavior: none`, `preventDefault` als `touchmove` |
| Peculiaritats d'iOS | Sense vibració, sense bloqueig d'orientació | Vibració opcional; missatge "gira el mòbil" en vertical |
| HTTPS | Alguns APIs del mòbil fallen en HTTP | Render ja dóna HTTPS; no fer servir IPs locals per provar en mòbils |
| Conflictes a Git | Feina perduda o trencada | Una carpeta per persona, commits petits, `git pull` abans de cada push |
| La IA reescriu massa codi | Trenca el que ja funcionava | Canvis petits i provats un a un; donar sempre el protocol com a context |
| Abast massa gran | Joc a mitges | P0 primer; P1 només després del control 4 |
| Demo en directe falla | Presentació sense joc | Vídeo del tràiler com a pla B; tenir 2 mòbils ja connectats abans de començar |

## Prompts d'IA per rol

Cada prompt comença amb el mateix bloc de context; després, demaneu un canvi petit i proveu-lo abans del següent. Guardeu al README els prompts que funcionin: són material per a la presentació.

**Bloc de context (enganxeu-lo sempre primer)**

```text
Estem fent "Tankada", un joc de tancs multijugador vist des de dalt, en 2 hores, per a un hackató.
Stack: Node.js + Express + Socket.IO, desplegat a Render (un sol servei). Frontend amb HTML, CSS i JS pla, sense frameworks ni bundler.
Rutes: / (landing), /screen (pantalla gran al projector), /play (mòbil com a comandament).
El servidor és autoritatiu a 30 ticks/s. Mapa 24x14 rajoles de 40 px.
Protocol: [enganxeu la taula d'esdeveniments i el format d'estat d'aquest document].
Vull codi curt, llegible i complet per als fitxers que et demano. No canviïs el protocol.
```

| Rol | Prompt suggerit |
| --- | --- |
| Backend | "Escriu `server/index.js` i `server/rooms.js`: Express serveix `public/`, rutes `/screen` i `/play`; Socket.IO gestiona `screen:create`, `player:join` (codi de 4 lletres, màxim 8 jugadors, 8 colors fixos, error si sala plena o nom repetit, reconnexió per nom) i emet `lobby`." |
| Backend | "Escriu `server/game.js`: bucle a 30 Hz per sala; tancs cercles de radi 14 que giren i avancen segons `input`; col·lisió amb rajoles; bales que surten del canó, rebota 1 cop, màxim 3 per tanc, 1 impacte mata; ronda acaba amb 1 viu, primer a 5 guanya; emet `state` compacte." |
| Pantalla | "Escriu `public/screen/` i `public/shared/draw.js`: en connectar envia `screen:create`, mostra el codi gran i un QR cap a `/play?code=CODI` (llibreria QR per CDN), llista de jugadors amb color, botó Començar; durant la partida dibuixa en un canvas que ocupa tota la pantalla el mapa i els tancs a partir de `state`, amb marcador lateral." |
| Mòbil | "Escriu `public/play/`: formulari de codi i nom (codi pre-omplert de `?code=`); després, vista horitzontal a pantalla completa sense zoom ni scroll, joystick virtual a l'esquerra i botó FOC a la dreta amb multitouch; envia `input {turn, move, fire}` només quan canvia; vibra en rebre `event` de tipus `hit` sobre mi." |
| Mòbil | "Afegeix un periscopi: un cercle al centre que dibuixa, amb `shared/draw.js`, la zona del mapa al voltant del meu tanc, centrada en ell i rotada perquè el canó apunti sempre amunt, amb un punt de mira. Fora del cercle, fons fosc on hi ha els controls." |
| Web | "Fes una landing `public/index.html` amb aquesta guia d'estil \[enganxeu la taula\]: hero amb logo, frase i botons Crear partida (`/screen`) i Unir-se (`/play`), seccions Com es juga (3 passos), Captures, Tràiler, Regles i Com està fet. Responsive, sense frameworks." |
| Desplegament | "Explica'm pas a pas com desplegar aquest repo Node a Render pla gratuït amb WebSockets: build command, start command, variable PORT, i com comprovar que Socket.IO funciona en HTTPS." |
| Tots (depurar) | "Aquest és l'error \[enganxeu\]. Aquest és el fitxer \[enganxeu\]. Dona'm només el canvi mínim per arreglar-ho." |

## Guió de la presentació

La demo va primer i amb el públic jugant: és el que es recorda. Els minuts són per a uns 8-10 min per grup; ajusteu-los quan sapigueu quants grups hi ha.

1. **Ganxo (30 s):** "Traieu el mòbil. Escanegeu aquest QR." Landing a la pantalla, clic a Crear partida.
2. **Demo en directe (3 min):** 4-8 persones del públic juguen 2-3 rondes. Ensenyeu un mòbil amb el periscopi a la càmera o en mostra.
3. **Arquitectura (1,5 min):** un esquema amb mòbils → servidor a Render → pantalla; per què servidor autoritatiu, 30 ticks/s i només inputs des del mòbil.
4. **Com hem fet servir la IA (2 min):** el bloc de context, 2 prompts que van funcionar i 1 que va fallar i com ho vam arreglar. Quina eina va fer cada rol.
5. **Organització (1 min):** rols, cronograma amb controls, què vam retallar per arribar.
6. **Aprenentatges (1 min):** una frase per persona (p. ex. latència real de la wifi, desplegar aviat, petits canvis amb la IA).
7. **Tancament (30 s):** URL a la pantalla perquè hi tornin a jugar.

**Abans de sortir:** URL oberta 5 min abans, `/screen` a punt, 2 mòbils de l'equip ja connectats, tràiler a punt com a pla B.
