# Tankada
Joc ORIGINAL de batalla de tancs vist des de dalt, multijugador en temps real (nom, art i mapa propis; no copiïs cap joc existent). Hackató UAB de 2h30.
- /screen: pantalla gran al projector. Crea sala (codi de 4 lletres + QR), sala d'espera, partida sencera vista des de dalt i marcador.
- /play: el mòbil és el comandament. Entra amb codi + nom i se li assigna un color.
- /: web de presentació amb botons "Crear partida" (/screen) i "Uneix-te" (/play).
- Una sola URL pública a Render (un sol servei Node). Repo GitHub: origin (gerardtristan/Hackat-).

## Stack
- Node.js 18+, Express 5, Socket.IO 4. PORT = process.env.PORT || 3000.
- Frontend: HTML, CSS i JS pla, sense frameworks ni bundler. Llibreries només per CDN (QR: qrcodejs de cdnjs). Socket.IO client: /socket.io/socket.io.js.
- Sales en memòria (Map), sense base de dades. El servidor és autoritatiu (bucle de 30 Hz per sala); els clients només envien inputs i dibuixen.

## Carpetes
- server/index.js: Express + Socket.IO; rutes /, /screen, /play; /health respon "ok"; serveix public/ estàtic.
- server/rooms.js: sales, entrada, reconnexió, espera. server/game.js: bucle, física, bales, rondes. server/map.js: generador de mapes aleatoris amb biomes.
- public/shared/biomes.js: paletes i textures de terra i parets per bioma (screen i play).
- public/shared/colors.js, public/shared/draw.js: colors i dibuix comú de mapa, tanc i bala (els fan servir screen, play i web).
- public/screen/ (index.html, screen.js) · public/play/ (index.html, play.js) · public/index.html, public/landing.css, public/landing.js, public/assets/ (web de la companya).
- tests/sim.js (prova automàtica amb socket.io-client) · README.md · DECISIONS.md.

## Regles del joc
- 2 a 8 jugadors. 8 colors fixos per ordre d'entrada. 9è jugador: join:error "full" ("Sala plena"). Qui entra a mitja ronda espera la següent (waiting:true). Reconnexió pel mateix nom: conserva color i punts. Nom repetit amb el jugador encara connectat: "name_taken".
- Mapa de 24x14 rajoles de 40 px (960x560), ALEATORI a cada ronda (vegeu "Mapes i biomes"), amb vora, parets interiors amb simetria puntual i 8 punts de sortida.
- Tanc = cercle de radi 14. Gira a 3 rad/s, avança a 110 px/s. Llisca per les parets (col·lisió X i Y per separat).
- Bales a 260 px/s, surten a 20 px del centre del tanc. Reboten 1 vegada; al segon impacte desapareixen. Vida màxima 4 s. Màxim 3 bales vives per tanc. 1 impacte mata, també la bala pròpia (ignorada els primers 0,15 s). Bala contra bala: desapareixen totes dues.
- Ronda: l'últim viu suma 1 punt (si no en queda cap, empat: winner null). Després: 3 s de rètol (round_end), recol·locació i compte enrere de 3 s (countdown) sense poder moure's. Guanya qui arriba primer a 5 punts (game_over). "Tornar a jugar" (game:restart) posa els punts a zero.
- Si un jugador es desconnecta en plena ronda, el seu tanc mor.
- Angle 0 = mirant a la dreta (+x); y creix cap avall. Avançar: x += cos(a)*v, y += sin(a)*v.

## Protocol Socket.IO (és el contracte; NO el canviïs)
```
pantalla->servidor  screen:create {}            servidor->pantalla  room:created {code}
mòbil->servidor     player:join {code,name}     servidor->mòbil     join:ok {id,color,waiting} | join:error {reason:"no_room"|"full"|"name_taken"}
servidor->sala      lobby {players:[{id,name,color,score,connected}]}
pantalla->servidor  game:start {} (mínim 2 jugadors)     pantalla->servidor game:restart {}
mòbil->servidor     input {turn:-1..1, move:-1..1, fire:bool}  (només quan canvia, com a màxim cada 50 ms; el servidor tracta fire com a flanc false->true)
servidor->sala      map {w:24,h:14,tile:40,walls:["1111...",...],biome,seed,decor:[[tipus,x,y,rot,escala],...]}  (a cada ronda nova, mapa nou)
servidor->sala      state {t, p:[[id,x,y,angle,alive],...], b:[[x,y],...], s:"lobby"|"countdown"|"playing"|"round_end"|"game_over"}  (30 per segon, x i y enters, angle amb 2 decimals)
servidor->sala      event {type:"hit",victim,by} | {type:"round_end",winner} | {type:"game_over",winner}
```
- "sala" = la room de Socket.IO amb el codi (pantalla + mòbils). id = identificador del jugador (estable en reconnexions). winner = id del jugador o null.
- walls: 14 strings de 24 caràcters, "1" = paret, "0" = terra.
- alive al state: 1 o 0 (o true/false; els clients han d'acceptar tots dos).

## Mapes i biomes (contracte de la millora visual)
- server/map.js exporta `generate(seed)` -> `{w:24,h:14,tile:40,walls,biome,seed,decor,spawns:[{x,y,angle}x8]}`. Determinista per llavor (PRNG mulberry32). El bioma també surt de la llavor.
- El missatge `map` és aquest objecte SENSE `spawns`. `GET /debug/map?seed=N` retorna l'objecte sencer (AMB spawns) per als modes ?fake=1.
- biome: "bosc" | "desert" | "neu" | "ruines" | "volca". walls és l'ÚNIC que compta per a col·lisions; decor és només decoratiu.
- decor: 25-50 elements `[tipus, x, y, rot, escala]` (x,y en px del món, rot en radians, escala ~0.6-1.4), només sobre terra i lluny dels spawns. Tipus possibles: "matoll","herba","bolet","tronc","roca","cactus","crater","petjades","bassal","runa","ferralla","esquerda". Els clients han de dibuixar un tipus desconegut com una taca petita genèrica (mai petar).
- Validacions del mapa: vora tancada; parets interiors amb simetria puntual (walls[r][c] === walls[13-r][23-c]); tot el terra connectat; cap passadís de menys de 2 rajoles (cada rajola de terra pertany a almenys un quadrat 2x2 de terra); parets interiors entre el 12% i el 22% de les 22x12 rajoles interiors; 8 spawns sobre terra (el cercle de radi 14 no toca paret), a >= 160 px entre ells, mirant cap al centre. 500 llavors en < 1 s.
- game.js guarda el mapa de la ronda a `room.game.map` i les col·lisions (tancs i bales) llegeixen `room.game.map.walls`. A cada newRound: `generate(Date.now() + ronda)`, tancs als spawns nous, emet el map nou.
- public/shared/biomes.js (classic script, globals): `window.BIOMES[nom] = {terra, terra2, paret, paretTop, cel, boira, decorColors:[...], nomCatala}`, `window.makeGroundCanvas(map)` -> canvas 960x560 amb el terra (soroll procedural), `window.makeWallCanvas(map)` -> canvas 960x560 transparent amb les parets i les seves ombres. Sense imatges externes. Funciona amb qualsevol bioma (desconegut -> "bosc").
- Pantalla: vista zenital realista (capa estàtica pre-renderitzada per mapa, efectes, ambient per bioma). Mòbil: càmera 3D en primera persona amb Three.js r128 (cdnjs, global), amb el periscopi 2D com a reserva si no hi ha WebGL.

## Estil
- Fons #14161a, terra #2e3a2a amb quadrícula subtil, parets #c9b48a amb vora fosca, accent #ffcc33.
- Tancs (per ordre): #e6194b #3cb44b #4363d8 #ffe119 #f58231 #911eb4 #42d4f4 #f032e6.
- Títols "Russo One", text "Inter" (Google Fonts). Estil pla, tipus pictograma militar, cantonades de 6 px.
- Tots els textos en català, curts i en imperatiu.

## Pantalla (/screen)
- En connectar envia screen:create. Codi molt gran + QR cap a location.origin+"/play?code=CODI", llista de jugadors (color, nom, punts, gris si desconnectat) i botó "Començar" (desactivat amb menys de 2 jugadors connectats).
- Partida: canvas a pantalla completa que escala el món mantenint proporcions, requestAnimationFrame interpolant entre els dos últims state; marcador lateral; codi petit a dalt.
- Rètols: compte enrere 3-2-1, "X guanya la ronda", pantalla final amb guanyador i "Tornar a jugar". Petit esclat quan mor un tanc. Sons amb Web Audio i botó per silenciar.
- Mode ?fake=1 amb dades falses per provar sense servidor. Si el socket triga a connectar: "Despertant el servidor...".

## Mòbil (/play)
- Formulari: codi (majúscules, pre-omplert amb ?code=) i nom (màx. 12 caràcters, recordat amb localStorage). Errors en català. Pantalla d'espera del meu color. Si el socket es reconnecta, torna a enviar player:join.
- Vista de joc horitzontal a pantalla completa, fons #14161a:
  - Centre: PERISCOPI, canvas circular (90% de l'alçada) amb vora de visor. Dibuixa amb shared/draw.js la zona al voltant del meu tanc (~6 rajoles de radi), centrada i girada perquè el canó apunti SEMPRE amunt (translate al centre, rotate(-angle-PI/2), translate(-x,-y)), clip circular, punt de mira fix i marques de distància.
  - Esquerra: joystick virtual (move = -dy, turn = dx, zona morta 20%). Dreta: botó "FOC" gran del meu color. Multitouch amb identificadors dels tocs.
  - Franja a dalt amb nom i punts. Mort: periscopi en gris amb "Eliminat". Compte enrere i resultats al periscopi.
  - Vibració en morir ([200,100,200]) i curta en fer un impacte, només si navigator.vibrate existeix.
- Bloqueig total: viewport user-scalable=no i maximum-scale=1, touch-action:none, overscroll-behavior:none, user-select:none, preventDefault a touchstart/touchmove amb {passive:false}, height 100dvh. En vertical: "Gira el mòbil". requestFullscreen si existeix, sense petar a iPhone.

## Web (/)
- La web pública DEFINITIVA és la de la companya (integrada des de "Archive - Web publica.zip"): public/index.html, public/landing.css, public/landing.js (carregats des de l'arrel: /landing.css, /landing.js) i imatges a public/assets/.
- És independent del joc: no fa servir shared/ ni Socket.IO. /screen i /play no carreguen res de la web.
- NO es redissenya: mantén el seu disseny i els seus textos. Només canvis de manteniment (enllaços, paths, imatges reals quan n'hi hagi).
- El seu formulari "Uneix-te" accepta qualsevol lletra i porta a /play?code=XXXX; /play ja diu "Aquesta sala no existeix" si el codi no és vàlid.

## Com treballem
- Canvis petits i provats. Toca només els fitxers que et toquen. No reescriguis el que ja funciona.
- Codi curt i llegible, amb comentaris breus en català. No canviïs el protocol.
- Si una cosa encalla més de 10 minuts, simplifica-la i apunta-ho a DECISIONS.md.
- npm test (tests/sim.js) ha de passar abans de cada commit.

## Agents
- Subagents a .claude/agents/: backend (server/, package.json), pantalla (public/screen/, public/shared/), mobil (public/play/; llegeix shared però no el modifica), web (només MANTÉ la web de la companya: public/index.html, landing.css, landing.js, assets/; no la redissenya), revisor (només lectura i Bash).
- Cada agent llegeix CLAUDE.md, no toca res fora de la seva carpeta (si li cal, ho diu a l'informe), no fa commits, i acaba amb un informe de 6 línies: fitxers, què fa, esdeveniments que envia i rep, com provar-ho, dubtes.
- El pilot (conversa principal) reparteix tasques en onades paral·leles, integra, escriu tests/sim.js, fa els commits i push.
