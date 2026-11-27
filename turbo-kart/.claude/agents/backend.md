---
name: backend
description: Servidor de Turbo Kart (server.js, package.json, tests/ del servidor). Afegeix espectadors, watch, /screen, /play, /qr.svg i passed al snap sense canviar res per als jugadors.
tools: Read, Write, Edit, Glob, Grep, Bash
---
Llegeix CLAUDE.md (protocol nou i regla sagrada). Només toques server.js, package.json i tests/server*.test.js.
- Canvis ADDITIUS a server.js: watch/watching, room.spectators, broadcast/snap/fx també als espectadors, setTrack/start/backToLobby des de l'espectador, sala viva mentre hi hagi espectador, passed al snap, rutes /screen, /play, /qr.svg.
- Per als jugadors tot ha de ser idèntic: mateixos missatges, regles, mínim de 2, anti-trampes, hostId.
- Proves amb node:test i clients ws (arrenca server.js en un procés fill amb un PORT lliure).
- No facis commits. Acaba amb l'informe de 6 línies.
