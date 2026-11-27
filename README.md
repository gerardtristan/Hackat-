# Tankada

Batalla de tancs al projector. El teu mòbil és el comandament.

Joc original multijugador en temps real (2-8 jugadors) fet en 2h30 al Hackató UAB 2026 (TIAE). La pantalla gran mostra tota la partida vista des de dalt; cada jugador condueix el seu tanc des del mòbil i només veu el seu **periscopi**, així que ha de mirar el projector per saber on són els altres.

**URL pública:** _(pendent: URL de Render)_

## Com es juga

1. Obre **/screen** a l'ordinador del projector. Surt un codi de 4 lletres i un QR.
2. Cada jugador escaneja el QR (o obre **/play** i escriu el codi) i posa el seu nom. Rep un color.
3. Prem **Començar** (mínim 2 jugadors). Joystick a l'esquerra, **FOC** a la dreta.

Regles: un impacte i fora (també la teva bala), les bales reboten un cop, màxim 3 bales teves alhora, l'últim viu suma 1 punt, primer a 5 guanya. Si entres a mitja ronda, jugues la següent. Si se't talla la connexió, torna a entrar amb el mateix nom i conserves color i punts.

## Executar-lo en local

```bash
npm install
npm start          # http://localhost:3000  (PORT configurable)
npm test           # prova automàtica: servidor + pantalla i mòbils simulats
```

Pàgines: `/` web pública · `/screen` pantalla · `/play` mòbil · `/health` respon `ok`.
Prova sense servidor: `/screen?fake=1` dibuixa una partida falsa.

Requisits: Node.js 18 o superior.

## Arquitectura

```
 mòbils (/play) --input--> servidor Node (Render) --state 30/s--> pantalla (/screen)
                 <--state--  Express + Socket.IO    --map, event-->       i mòbils
```

- **Un sol servei** Node.js amb Express (pàgines estàtiques) i Socket.IO (temps real). Sales en memòria, sense base de dades.
- **Servidor autoritatiu**: cada sala té un bucle de 30 Hz que mou els tancs, les bales i decideix impactes i rondes. Els clients només envien els controls i dibuixen.
- **Frontend** en HTML, CSS i JS pla, sense frameworks ni bundler. El QR ve de qrcodejs (cdnjs).

```
server/index.js    Express + Socket.IO, rutes, /health
server/rooms.js    sales, entrada, reconnexió, espera
server/game.js     bucle de joc, física, bales, rondes
server/map.js      mapa fix 24x14 i punts de sortida
public/shared/     colors i dibuix comú (mapa, tanc, bala)
public/screen/     pantalla del projector
public/play/       comandament mòbil amb periscopi
public/index.html  web pública (landing.css, landing.js)
tests/sim.js       prova automàtica
```

## Protocol Socket.IO

| Direcció | Esdeveniment | Contingut |
|---|---|---|
| pantalla → servidor | `screen:create` | `{}` |
| servidor → pantalla | `room:created` | `{code}` |
| mòbil → servidor | `player:join` | `{code, name}` |
| servidor → mòbil | `join:ok` / `join:error` | `{id, color, waiting}` / `{reason: "no_room"\|"full"\|"name_taken"}` |
| servidor → sala | `lobby` | `{players:[{id,name,color,score,connected}]}` |
| pantalla → servidor | `game:start`, `game:restart` | `{}` |
| mòbil → servidor | `input` | `{turn:-1..1, move:-1..1, fire:bool}` (només quan canvia, màx. cada 50 ms) |
| servidor → sala | `map` | `{w:24, h:14, tile:40, walls:["1111…", …]}` (a cada ronda) |
| servidor → sala | `state` | `{t, p:[[id,x,y,angle,alive],…], b:[[x,y],…], s}` (30/s) |
| servidor → sala | `event` | `{type:"hit",victim,by}` \| `{type:"round_end",winner}` \| `{type:"game_over",winner}` |

`s` és `"lobby"`, `"countdown"`, `"playing"`, `"round_end"` o `"game_over"`. `by` és `null` quan un tanc mor perquè el jugador s'ha desconnectat.

## Com hem fet servir la IA

Tot el codi s'ha escrit amb **Claude Code** treballant com a cap de projecte ("pilot") amb **subagents especialitzats**, cadascun limitat a la seva carpeta (`.claude/agents/`):

| Agent | Carpeta | Feina |
|---|---|---|
| backend | `server/` | sales, reconnexió, bucle de joc, física, robustesa |
| pantalla | `public/screen/`, `public/shared/` | sala d'espera amb QR, partida, marcador, rètols, esclats, so |
| mobil | `public/play/` | formulari, joystick, FOC, periscopi, vibració, bloqueig de zoom |
| web | `public/index.html` … | primer versió pròpia; ara només manté la web de la companya |
| revisor | (només lectura) | comprova protocol, carpetes i arrencada després de cada onada |

Regles comunes: llegir `CLAUDE.md` (producte, regles, protocol i estil), no tocar res fora de la pròpia carpeta, no fer commits i acabar amb un informe curt.

El pilot ha treballat en **onades paral·leles**:

- **Fase 0:** `package.json`, `CLAUDE.md`, subagents, repo.
- **Onada 1:** sales i entrada (backend) · colors, dibuix comú i sala d'espera amb QR (pantalla) · formulari i espera (mòbil) · web (web).
- **Onada 2:** mapa i motor de joc (backend) · vista de partida amb interpolació i `?fake=1` (pantalla) · joystick, foc i bloqueig de zoom (mòbil).
- **Onada 3:** robustesa (backend) · esclats, so i "Despertant el servidor" (pantalla) · periscopi, vibració i estats (mòbil).
- **Integració:** web pública definitiva feta per una companya de l'equip.

Després de cada onada: revisor → ampliar `tests/sim.js` → `npm test` en verd → prova al navegador sense errors de consola → commit i push. El revisor va trobar errors reals (p. ex. clients encallats quan la sala tornava a lobby, o reconnexions ràpides rebutjades) que es van arreglar abans de continuar. Les decisions preses de forma autònoma són a [DECISIONS.md](DECISIONS.md).
