# Decisions

Decisions del pilot, una línia cadascuna (la més simple quan hi havia dubte).

- **Una web amb diversos jocs (canvi de l'usuari):** Ales de Cendra va dins del repo Hackató, amb el mateix servei de Render que Tankada, sota /ales i el namespace "/ales" (els codis de sala i els events no es barregen amb els de Tankada). Fins a acabar l'onada 1 es treballa a la carpeta germana; després es mou a Hackató/ales-de-cendra (sense el seu .git) i el servidor de Tankada fa `require('../ales-de-cendra/server').mount(app, io)`.
- **Sense package.json propi en producció:** Ales fa servir express i socket.io de l'arrel de Hackató (mateixes versions). server/rooms.js i public/shared/colors.js són còpies adaptades de Tankada.
- **Subagents:** la sessió del pilot s'obre a la carpeta de Tankada, així que els agents de .claude/agents/ que carrega són els de Tankada. Es fan servir agents generals amb el brief d'Ales de Cendra (i el seu fitxer de .claude/agents/ com a abast).
- **join:ok / join:error** per a "{ok,id,color}|{error}": és el que ja fa i prova rooms.js de Tankada; join:ok porta també waiting.
- **state porta `s` (fase)** com a Tankada; el pla no el tenia i els clients el necessiten per als rètols.
- **Events amb `t`:** hit, burn, extinguished, kill, crash (amb cause), pickup, bridge. kill = hi ha un jugador responsable; crash = no n'hi ha.
- **map porta bridges** (i rings inicials, normalment []), però el relleu surt de TERRAIN.generate(seed) a tots dos costats.
- **Sortida en tangent:** al cercle de radi 120 tots miren en tangent; mirant al centre es xocarien en 3 s.
- **Coordenades com a Three.js:** y = altura, el terra és el pla x-z. yaw creix girant a la dreta (de +x cap a +z).
- **Tankada no té encara modes.js, power-ups, tempesta ni kill feed:** es fan de nou aquí seguint el pla.
- **Ponts:** y = centre del tauler (gruix 2), angle = direcció de la llargada (mateix conveni que yaw), len 44, width 8. Les bales moren en tocar terra o un pont.
- **Fases:** els avions queden quiets durant countdown i round_end. La invulnerabilitat (flag 32) només protegeix de bales. game:end arriba 3 s després del round:end, com a Tankada.
- **yaw dins (-π, π]:** pantalla i mòbil interpolen pel camí curt.
- **Bales:** col·lisió segment contra esfera, perquè a 160 u/s no travessin un avió entre dos ticks.
- **Escena a la pantalla:** far 1000 i boira 380..950 (des de y=250 la boira de 150..350 tapava el mapa); avions ×2,2 a la vista general perquè es vegin al projector. ACScene.create accepta {far, fogNear, fogFar}; sense opts, valors del mòbil.
- **Kill feed de la pantalla:** surt dels events kill/crash, no del k del state (per no duplicar baixes).
- **Còpia de treball i còpia del repo:** mentre els agents treballen, la carpeta germana és la de treball; a cada commit el pilot la copia a Hackató/ales-de-cendra (sense .git, node_modules ni package-lock) quan npm test passa. En acabar, només quedarà la de Hackató.
- **Integració a Tankada:** una sola línia al seu server/index.js: `require('../ales-de-cendra/server').mount(app, io)`.
- **Foc i power-ups:** un segon impacte mentre s'apaga també tomba; fora de la tempesta l'avió es torna a encendre el tick següent; el primer anell surt als 12 s; ids d'anell numèrics; turbo i triple es renoven (no s'acumulen); +1 extintor pot passar de 2; els anells poden sortir dins la tempesta. rooms.js guarda el flanc de l'extintor a player.extPressed (es buida a cada ronda).
- **Arrencada a sim.js:** límit de 20 s (amb la màquina carregada 8 s no n'hi havia prou).
- **Brúixola:** N = -z del món (amunt a la vista zenital), E = +x; rumb = yaw + 90°.
- **Sentits del pitch:** joystick amunt = morro amunt (arcade); giroscopi: allunyar la part de dalt del mòbil = morro avall (com una palanca). Es manté així; si a les proves confon, és una línia a controls.js.
- **Giroscopi:** calibrar amb el mòbil inclinat (prop de la vertical els angles salten; apuntat com a shortcut a controls.js).
- **Caiguda dels avions:** la calcula el client (scene.js, des de l'última velocitat, amb gravetat i barrina, màx. 4 s); ignora la posició que envia el servidor per als morts. Ho veuen pantalla i mòbil.
- **Silenci recordat:** pantalla "ac_muted", mòbil "ales:mut".
- **Bucle del servidor:** setTimeout amb horari fix (setInterval a Windows donava 21-24 ticks/s); si el retard passa de 200 ms es reinicia l'horari.
- **Modes:** rei sense tempesta, temps a la zona acumulat per jugador, reaparició amb 2 càrregues i bonus de pont nou; equips amb un sol equip connectat acaba com la clàssica; a caos l'escut segueix absorbint un tret; game:end també emet lobby.
- **Biomes:** la llavor tria el bioma (cendra ~40%, la resta ~15% cadascun) i canvia les proporcions del decor i el relleu (volcà més abrupte, desert més suau, ruines amb 45-60 elements).
- **Mòbil:** ajust automàtic de rendiment (pixelRatio 1,5 → 1,2 → 1 i després boira a 250) si baixa de 28 fps durant 3 s; camera.far es queda a 350 per no tallar l'esfera del cel. Sense HUD de modes ni so al mòbil (no ha donat temps).
- **Onada 4 (clients):** director automàtic a la pantalla (10 s sense tocar res, canvia cada 8 s); equips amb colors A taronja #ff8a3a i B blau #5fc8ff; "dins la zona" del rei = viu, distància horitzontal < radi i y dins cy±25. So al mòbil a public/play/sound.js (AudioContext creat al clic de JUGAR).
