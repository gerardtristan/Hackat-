# Decisions

Decisions preses de forma autònoma durant el hackató (la més simple quan hi havia dubte).

- **Repo GitHub:** ja hi havia un remot `origin` = gerardtristan/Hackat- (GitHub converteix "Hackató" en "Hackat-"). `gh` no està instal·lat, així que fem servir aquest remot en lloc de crear-ne un de nou anomenat "Hackato".
- **PDF de l'enunciat:** no es puja al repo (`*.pdf` a .gitignore); és material del curs i pesa 1,2 MB.
- **Express 5:** npm instal·la la versió 5; les rutes simples que fem servir funcionen igual.
- **Subagents:** els agents personalitzats de .claude/agents/ no estan carregats en aquesta sessió; fem servir subagents generals amb les instruccions de cada agent enganxades al principi.
- **alive al state:** el servidor envia 1/0; els clients accepten també true/false.
- **Pantalla que es reconnecta:** crea una sala nova (els mòbils han de tornar a entrar amb el codi nou). És el més simple.
- **Tràiler:** `<video preload="none">` perquè no demani trailer.mp4 fins que algú premi play (encara no hi ha vídeo).
- **favicon.ico:** el servidor respon 204 per evitar un 404 a la consola.
- **Reconnexió ràpida:** si un mòbil torna a entrar abans que el servidor detecti la desconnexió (~15 s amb pingInterval 10 s + pingTimeout 5 s), rep name_taken; el mòbil ho reintenta sol.
- **game.js amb temps simulat:** totes les fases (countdown, round_end) van per `step(io, room, dt)` sense setTimeout, perquè tests/sim.js pugui provar rondes i game_over sense esperar.
- **hit amb by:null:** quan un jugador es desconnecta en plena ronda el seu tanc mor i s'envia `{type:"hit", victim, by:null}`. Els clients ho han d'acceptar.
- **Qui espera la propera ronda** veu la vista de joc amb el missatge "Espera la propera ronda" (no la pantalla d'espera).
- **Compte enrere al client:** el protocol no envia els segons; cada client compta 3 s des del primer state en countdown.
- **Web pública de la companya:** substitueix la nostra (index.html, landing.css, landing.js a public/). Només hem canviat: pòster a /assets/poster.png, preload="none" al vídeo i l'enllaç de GitHub del peu. S'ha esborrat public/assets/landing.js (ja no el feia servir ningú). L'agent web a partir d'ara només la manté, no la redissenya.
- **Captures a la web:** a la seva web les `<img>` de screen.png i phone.png estan comentades amb un "Captura aviat"; no les descomentem (és el seu disseny) fins que hi hagi captures reals.
- **Codis amb I/O al formulari de la web:** no es filtra; /play ja respon "Aquesta sala no existeix".
- **Tick amb dt real:** a Windows el setInterval de 33 ms anava a ~54 ms; el bucle fa servir el temps real transcorregut (màxim 0,1 s) perquè el joc i el compte enrere tinguin la durada correcta.
- **Pas a lobby:** un sol lloc (`toLobby` a game.js) atura el bucle i emet `lobby` i `state` amb s:"lobby", perquè pantalla i mòbils tornin a la sala d'espera.
- **Mapes aleatoris:** `generate(seed)` amb mulberry32; si un mapa no passa les validacions es torna a generar (~10% dels intents). El mapa de cada ronda viu a `room.game.map`; en reconnectar-se, el mòbil rep el map actual.
- **Proves de posició:** tests/sim.js substitueix les parets per un mapa obert conegut (només vora) per col·locar tancs a posicions fixes; la prova de parets fa servir mapes aleatoris reals.
- **Captures:** a public/assets/captures/ (per a la web i la presentació), fetes amb el mode ?fake=1.
- **mode:set:** esdeveniment nou pantalla->servidor perquè el mòbil vegi el mode triat a la sala d'espera abans de Començar (el contracte només tenia game:start {mode}).
- **hit es manté:** quan un tanc mor s'envia `kill` (amb causa) i també el `hit` de sempre, perquè els clients antics no es trenquin.
- **Equips:** es reparteixen en començar (alternant per ordre d'entrada); qui entra després va a l'equip més petit. En empat d'equips, `team` és null.
- **Rei:** els punts del turó també es copien a `player.score`; qui entra a mitja partida rep un tanc als ~3 s.
- **Extintor:** el temps de foc s'atura mentre es repara. El botó del mòbil diu "APAGA" (imperatiu, com la resta de textos).
- **Tempesta:** l'escut no protegeix de la tempesta. El cercle va de cobrir tot el mapa a radi 60 en 30 s.
- **Test de temps del generador:** mesura temps de CPU del procés (no de rellotge) perquè no falli quan la màquina va carregada.
- **Tret triple:** pot superar el màxim de bales vives (el límit es comprova abans del tret); és el que fa valuós el power-up.
- **Desconnexió en plena ronda:** el tanc mor amb `hit {by:null}` però sense `kill` (no hi ha causa "desconnexió" i no volem desconnexions al registre de baixes).
- **Web:** / és el hub dels 3 jocs; la landing de Tankada és a /tankada
- **Turbo Kart:** es serveix a /kart dins del servidor de Tankada; el WebSocket del kart és qualsevol upgrade que no sigui /socket.io (Socket.IO amb destroyUpgrade: false). Còpia del seu historial git a ..	urbo-kart-git-backup.
