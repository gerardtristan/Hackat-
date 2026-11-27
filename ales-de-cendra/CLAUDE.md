# Ales de Cendra
Joc ORIGINAL de combat aeri arcade per a 2-8 jugadors (nom, art i mapa propis; no copiïs cap joc existent). Hackató UAB, 2 h.
- /ales/screen: pantalla gran al projector. Crea sala (codi de 4 lletres + QR), sala d'espera, cel 3D sobre un món postapocalíptic, marcador.
- /ales/play: el mòbil és la cabina d'un avió (1a persona). Entra amb codi + nom (?code=) i se li assigna un color.
- /ales/: landing mínima amb "Crear partida" i "Uneix-te".
- Una web amb diversos jocs: Ales de Cendra viu al MATEIX repo i al MATEIX servei de Render que Tankada, sota el prefix /ales i el namespace de Socket.IO "/ales". server/index.js exporta mount(app, io), i el servidor de Tankada el crida. Executat sol (`node server/index.js`), serveix el mateix i redirigeix / cap a /ales/.
- Tots els clients: rutes absolutes amb /ales/ (p. ex. /ales/shared/scene.js), `io('/ales')` i claus de localStorage amb el prefix "ales:". /socket.io/socket.io.js no canvia.
- Ningú toca els fitxers de Tankada; la integració (2 línies al seu server/index.js) la fa el pilot.

## Stack
- Node.js 18+, Express 5, Socket.IO 4. PORT = process.env.PORT || 3000.
- Frontend: HTML, CSS i JS pla, sense frameworks ni bundler. Three.js r128 per CDN (cdnjs, global THREE). QR: qrcodejs de cdnjs. Socket.IO client: /socket.io/socket.io.js.
- Sales en memòria (Map), sense base de dades. Servidor autoritatiu a 30 ticks/s; els mòbils només envien controls i dibuixen.

## Carpetes (entre parèntesis, l'agent responsable)
- server/index.js: Express + Socket.IO; rutes /, /screen, /play; /health respon "ok"; /debug/map?seed=N; serveix public/. (backend)
- server/rooms.js: sales, codi, colors, reconnexió, espera (copiat de Tankada). (backend)
- server/game.js: bucle 30 Hz, vol, bales, foc, extintor, rondes. Temps simulat amb step(io, room, dt) perquè els tests no esperin. Exporta start(io, room), stop(room), playerLeft(io, room, player). (backend)
- server/collide.js: terreny, AABB, esferes. server/modes.js: classica (P0), equips, rei, caos (P2). (backend)
- public/shared/terrain.js: heightmap des de la llavor, el MATEIX fitxer per a servidor (require) i navegador (script). (backend)
- public/shared/colors.js: 8 colors de jugador i paleta. (pantalla)
- public/shared/scene.js: escena Three.js (terreny, cel, boira, decorat). public/shared/plane.js: malla low-poly de l'avió, fum, foc, bales. (pantalla)
- public/screen/ (index.html, screen.js): lobby, QR, càmera general i seguiment. (pantalla)
- public/play/ (index.html, play.js, controls.js): cabina, HUD, giroscopi, joystick, recentrar. (mobil)
- public/index.html: landing. (pilot)
- tests/sim.js: prova automàtica amb socket.io-client (npm test). (pilot; el backend hi afegeix proves del joc)
- tests/bots.js: bots de càrrega i validador de protocol (`node tests/bots.js [segons] [bots]`, URL=... per provar Render). (revisor)
- CLAUDE.md, DECISIONS.md, package.json. (pilot)

## Món i unitats
- Món de 400x400 u. x i z van de 0 a 400 (pla horitzontal); y és l'altura (amunt). Com a Three.js.
- yaw (guinyada) 0 = mirant cap a +x; yaw creix girant a la dreta (de +x cap a +z). pitch (capcineig) positiu = morro amunt.
- Direcció: dx = cos(pitch)*cos(yaw), dy = sin(pitch), dz = cos(pitch)*sin(yaw).
- Angles en radians al protocol.

## Regles del joc
- 2 a 8 jugadors, 8 colors fixos per ordre d'entrada. 9è: join:error "full". Qui entra a mitja ronda espera (waiting:true). Reconnexió pel mateix nom: conserva color i punts. Nom repetit amb el jugador connectat: "name_taken". Desconnexió en plena ronda: l'avió cau.
- Vol arcade: velocitat constant 40 u/s. yaw fins a 90°/s. pitch fins a 60°/s, limitat a ±45°, i torna suau a 0 si l'entrada és 0 (auto-anivellat). roll = només visual (input.yaw × 40°).
- Límits: sostre a y=120 (no es pot pujar més). Vores del mapa: l'avió gira sol cap a dins. Terra: si y < heightAt(x,z) + 1,5 l'avió cau.
- Xoc amb el terreny, un pont o un altre avió: destruït (els dos si és entre avions). Radi de l'avió: 3 u.
- Bales: 160 u/s, vida 1,5 s, 5 trets/s mentre fire està premut. Surten 4 u davant del morro. Col·lisió esfera radi 3. La bala pròpia s'ignora.
- Primer impacte = foc (crema 5 s, fum negre). Segon impacte mentre crema = cau. Si s'acaben els 5 s cremant sense apagar-lo, també cau.
- Extintor: 2 càrregues per ronda. Apagar dura 2,5 s: avió al 40% de velocitat i sense disparar; en acabar, ja no crema.
- Ronda: tots surten en cercle de radi 120 al voltant del centre, a y=60, mirant en tangent (tots giren en el mateix sentit). 3 s de compte enrere (countdown, sense moure's) i 3 s d'invulnerabilitat. L'últim avió en l'aire suma 1 punt (cap: winner null). 3 s de rètol (round_end). Primer a 5 punts guanya (game_over). game:restart posa els punts a zero.
- P1 (només si P0 va a Render): power-ups en anells (escut, turbo ×1,6 3 s, tret triple 8 s, +1 extintor), un cada 12 s, màxim 3. Tempesta: als 60 s un cilindre es tanca fins a radi 60 en 45 s; fora, l'avió s'encén. Passar per sota d'un pont = power-up aleatori.

## Protocol Socket.IO (és el contracte; NOMÉS el pilot el canvia, i actualitzant aquest fitxer)
```
pantalla->servidor  screen:create {}            servidor->pantalla  room:created {code}
mòbil->servidor     player:join {code,name}     servidor->mòbil     join:ok {id,color,waiting} | join:error {reason:"no_room"|"full"|"name_taken"}
servidor->sala      lobby {players:[{id,name,color,score,connected}], mode}
pantalla->servidor  game:start {mode} (mínim 2 jugadors; mode per defecte "classica")    pantalla->servidor  game:restart {}
mòbil->servidor     input {yaw:-1..1, pitch:-1..1, fire:bool, ext:bool}  (màx. 20 per segon, i només si canvia >5% o canvia un botó; fire = mantenir premut; ext = flanc false->true)
servidor->sala      map {seed, biome, size:400, res:64, bridges:[{x,z,angle,len,width,y}], rings:[]}  (a cada ronda; el relleu surt de TERRAIN.generate(seed); rings = anells inicials, els vius van al state)
servidor->sala      state {t, s, p:[[id,x,y,z,yaw,pitch,roll,alive,flags,ext],...], b:[[x,y,z],...], r:[[id,x,y,z,type],...], z:[cx,cz,radi]|null, k:[[killer,victim],...], sc?:{id:punts}}  (30/s)
servidor->sala      event {t:"hit"|"burn"|"extinguished"|"kill"|"crash"|"pickup"|"bridge", ...}
servidor->sala      round:end {winner, scores}    game:end {winner, scores}
```
- Números del state amb 1 decimal; angles (yaw, pitch, roll) amb 2. s = "lobby"|"countdown"|"playing"|"round_end"|"game_over". alive: 1/0 (els clients accepten també true/false).
- flags (bits): 1 crema, 2 escut, 4 turbo, 8 tret triple, 16 apagant, 32 invulnerable. ext = càrregues d'extintor.
- Modes (server/modes.js): classica, equips (A = posicions parelles, B = senars; sense foc amic; round:end/game:end porten team:"A"|"B"|null), rei (state.h = [cx, 65, cz, 30], zona de y=40 a 90 que es mou cada 20 s; 1 punt/s si hi ets sol; reaparició als 3 s; primer a 30), caos (un tret tomba, anells cada 4 s, màx. 6). Mode desconegut = classica. h només s'envia en mode rei.
- r: anells vius (id numèric); type = "escut"|"turbo"|"triple"|"extintor". z: tempesta (null si encara no s'ha activat).
- k: baixes d'aquest tick (killer = id o null). sc: només quan canvien els punts. scores = {id: punts}. winner = id o null.
- Events:
  - {t:"hit", victim, by, shield:bool}: una bala toca un avió (shield:true si l'escut l'ha absorbit).
  - {t:"burn", victim, by}: l'avió s'encén (by null si és la tempesta).
  - {t:"extinguished", id}: l'extintor ha acabat d'apagar el foc.
  - {t:"kill", victim, by}: tombat per un jugador (segon impacte, o ha cremat del tot i by = qui l'havia encès).
  - {t:"crash", victim, cause:"terra"|"pont"|"avio"|"foc"|"tempesta"|"desconnexio"}: cau sense ningú a qui atribuir-ho.
  - {t:"pickup", id, type}: ha travessat un anell. {t:"bridge", id, type}: ha passat per sota d'un pont i rep el power-up type.
- "sala" = la room de Socket.IO amb el codi. id del jugador estable en reconnexions. El lobby s'emet també en acabar cada ronda (punts nous).
- screen:follow NO va al servidor: la càmera de seguiment és cosa de la pantalla.

## Terreny (contracte de public/shared/terrain.js)
- UMD: `module.exports` a Node, `window.TERRAIN` al navegador. Sense dependències. Determinista per llavor (PRNG mulberry32).
- `TERRAIN.generate(seed)` -> `{seed, biome, size:400, res:64, h:Float32Array(64*64), bridges:[{x,z,angle,len,width,y}], decor:[[tipus,x,z,rot,escala],...]}`. h[j*64+i] = altura del vèrtex (i,j), i en x i j en z, separats 400/63 u.
- `TERRAIN.heightAt(t, x, z)` -> altura amb interpolació bilineal (fora del mapa: altura de la vora).
- Soroll de 3 octaves, altura 0-70 u, centre aplanat. Riu: franja a altura 2. 2-3 ponts a y 15-20 sobre el riu. biome: "cendra" (per defecte) i P2: "desert","neu","volca","ruines".
- decor (només visual): "runa","torre","arbre","carcassa","fum". Tipus desconegut: els clients dibuixen una caixa petita genèrica (mai petar).
- Col·lisió al servidor: només heightAt + AABB dels ponts. Res més.
- `GET /debug/map?seed=N` retorna `TERRAIN.generate(N)` en JSON (h com a array).

## Càmeres
- Mòbil: cabina en 1a persona a la posició de l'avió propi, amb el roll aplicat. FOV 75, far 350, boira des de 150. HUD en HTML/CSS a sobre (mira, brúixola, altímetre, foc, extintor, marcador, fletxes cap als enemics). Interpolació entre els dos últims state. Mort: segueix qui t'ha tombat.
- Pantalla: vista general alta en diagonal (y=250, 55°) que gira lentament, nom sobre cada avió. Tecles 1-8 o clic al marcador = seguiment en 3a persona (18 u darrere, 6 u amunt, lerp). 0 o Esc = vista general.
- Rendiment: una sola malla de terreny (PlaneGeometry 400x400 amb 63x63 segments, colors per vèrtex), materials Lambert, sense ombres, decorat amb InstancedMesh, setPixelRatio(min(devicePixelRatio, 1.5)). Objectiu: 30+ FPS al mòbil.

## Controls al mòbil
- Horitzontal, dues mans. Polze esquerre: joystick invisible (apareix on toques). Polze dret: FOC gran (mantenir = ràfega) i EXTINTOR petit amb el comptador. A dalt: RECENTRAR i icona del mode (giroscopi/joystick).
- Giroscopi (P1): deviceorientation, eixos segons screen.orientation.angle. Calibratge en prémer "Jugar" o RECENTRAR. Zona morta ±5°, rang ±30°, corba quadràtica, suavitzat exponencial 0,2. Només s'envien valors -1..1.
- iOS: DeviceOrientationEvent.requestPermission() dins del clic de "Jugar" (el mateix que requestFullscreen). Només HTTPS. Si es denega o no arriben dades en 1 s: joystick (X = gir, Y = morro) i avís curt. El joc ha de ser 100% jugable amb joystick. Teclat a l'ordinador: fletxes + espai.
- Bloqueig: user-scalable=no, maximum-scale=1, touch-action:none, overscroll-behavior:none, user-select:none, preventDefault a touchstart/touchmove amb {passive:false}, height 100dvh. En vertical: "Gira el mòbil".

## Estil
- Ambient: cel cendra-taronja, boira taronja/marró, sol baix vermell. Terreny per altura: fang fosc, roca, cims amb cendra blanquinosa.
- UI: fons #14161a, accent #ffcc33. Colors dels avions (per ordre): #e6194b #3cb44b #4363d8 #ffe119 #f58231 #911eb4 #42d4f4 #f032e6.
- Títols "Russo One", text "Inter" (Google Fonts). Cantonades de 6 px. Tots els textos en català, curts i en imperatiu.

## Com treballem
- Canvis petits i provats. Toca només els teus fitxers. No reescriguis el que ja funciona. Codi curt amb comentaris breus en català.
- Si una cosa encalla més de 10 minuts, simplifica-la i apunta-ho a DECISIONS.md.
- npm test (tests/sim.js) ha de passar abans de cada commit.
- Prioritats: P0 desplegat i provat amb 2 mòbils reals a Render a l'hora 1:15. P1 només si P0 ja funciona. A l'1:55 es congela.

## Agents
- Subagents a .claude/agents/: backend, pantalla, mobil, revisor (vegeu la taula de Carpetes).
- Cada agent llegeix CLAUDE.md, no toca res fora dels seus fitxers (si li cal, ho diu a l'informe), no fa commits, i acaba amb un informe de 6 línies: fitxers, què fa, esdeveniments que envia i rep, com provar-ho, dubtes.
- El pilot (conversa principal) reparteix tasques en onades paral·leles, integra, decideix, fa els commits i push.
