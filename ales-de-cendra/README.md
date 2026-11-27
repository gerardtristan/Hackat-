# Ales de Cendra

Combat aeri arcade en 3D per a 2-8 jugadors sobre un món postapocalíptic. La pantalla gran mostra el cel i cada mòbil és la cabina d'un avió. És el segon joc de la web de Tankada (mateix servidor i mateix repo).

**URL:** https://tankada.onrender.com/ales/ (si fa estona que ningú hi entra, Render triga uns 30 s a despertar-se)

## Com jugar
1. Obre **/ales/screen** a l'ordinador del projector. Surten un codi de 4 lletres i un QR.
2. Cada jugador escaneja el QR (o va a /ales/play i hi escriu el codi), posa un nom i prem **JUGAR**.
3. Quan hi ha 2 pilots o més, prem **Començar** a la pantalla.
4. L'últim avió en l'aire guanya la ronda. Guanya qui arriba primer a 5 rondes.

## Controls
- **Mòbil en horitzontal:** inclina'l per pilotar (giroscopi). RECENTRAR posa a zero la posició actual.
- **Joystick:** el polze esquerre, allà on toquis. Surt sol si no hi ha giroscopi; es pot triar amb el botó GIRO/JOYSTICK.
- **FOC:** mantén premut per disparar ràfegues. **EXTINTOR:** apaga el foc (2 càrregues per ronda; mentre apagues vas lent i no dispares).
- **Ordinador (proves):** fletxes per pilotar, espai per disparar, E per a l'extintor.
- **Pantalla:** tecles 1-8 o clic al marcador per seguir un pilot en 3a persona; 0 o Esc tornen a la vista general.

## Regles
- El primer impacte t'encén; si no t'apagues en 5 s o et tornen a tocar, caus. Xocar amb el terra, un pont o un altre avió també et tomba.
- Anells flotants: escut, turbo, tret triple i +1 extintor. Passar per sota d'un pont dona un power-up.
- Al minut de ronda, una tempesta de cendra tanca el mapa cap al centre i crema qui queda fora.

## Arquitectura
- Node.js + Express + Socket.IO. El servidor de Tankada fa `require('../ales-de-cendra/server').mount(app, io)`: Ales viu sota /ales i al namespace "/ales", així els dos jocs no es barregen.
- Servidor autoritatiu a 30 ticks/s (server/game.js): els mòbils només envien controls de -1 a 1 i el servidor envia un state compacte (~500 B) a tota la sala.
- El relleu es genera amb una llavor (public/shared/terrain.js), el mateix fitxer al servidor i al navegador: només s'envia la llavor, no el mapa.
- Three.js r128 a tots dos costats amb la mateixa escena (scene.js, plane.js); només canvia la càmera (general o en 3a persona a la pantalla, cabina al mòbil).
- Protocol i decisions: CLAUDE.md i DECISIONS.md.

## Proves
- `node ales-de-cendra/tests/sim.js`: sales, terreny i totes les mecàniques del joc amb temps simulat.
- `node ales-de-cendra/tests/bots.js [segons] [bots]`: bots que juguen i validen el protocol (`URL=https://tankada.onrender.com` per provar Render).
- Les pàgines tenen un mode `?fake=1` per veure-les sense servidor.

## Per a la presentació
1. **Problema:** un projector i uns quants mòbils no fan una partida: cal un joc que s'entengui en 10 segons i on el mòbil sigui el comandament sense instal·lar res.
2. **Solució:** Ales de Cendra converteix cada mòbil en la cabina d'un avió que es pilota inclinant-lo, mentre el projector mostra tota la batalla en 3D.
3. **Com hem fet servir la IA:** una conversa pilot de Claude Code ha escrit el contracte (CLAUDE.md) i ha coordinat quatre agents en paral·lel (servidor, pantalla, mòbil i revisor amb bots), integrant i provant cada onada.
4. **Arquitectura:** un sol servidor Node autoritatiu a 30 ticks/s per a dos jocs, un terreny generat per llavor compartit entre servidor i navegador, i Three.js a les dues pantalles.
5. **Següents passos:** més modes de joc, biomes per ronda, un director automàtic de càmera i provar-lo amb 8 mòbils reals en una sala.
