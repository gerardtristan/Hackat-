const KART_URL = '/kart'; // Turbo Kart muntat en aquest servidor. Si va en un altre servei de Render, posa'n l'URL sense barra final (p. ex. 'https://turbo-kart.onrender.com'). Buit = targeta "Aviat"

/* ===== DADES DELS JOCS DEL HUB =====
   Captures: copia la imatge a la carpeta del joc (camp `carpeta`) i afegeix
   { fitxer: 'nom.png', alt: 'Què es veu' } a `captures`.
   Tràiler: copia el vídeo a la carpeta i posa la ruta sencera a `trailer`
   (p. ex. '/assets/jocs/ales/trailer.mp4'). Si el fitxer no hi és, no surt. */

const COLLECTION = 'HACKATÓ ARCADE';

const GAMES = [
  {
    id: 'tankada',
    nom: 'Tankada',
    frase: 'Batalla de tancs al projector. El teu mòbil és el periscopi.',
    descripcio: 'Tancs vistos des de dalt, amb un mapa nou a cada ronda. El projector ensenya tota la partida i el mòbil només el teu voltant. Fes rebotar les bales, apaga el foc amb l\'extintor i tria entre 4 modes.',
    jugadors: '2–8 jugadors',
    accent: '#ffcc33',
    screenUrl: '/screen',
    playUrl: '/play?code=',
    infoUrl: '/tankada/',
    carpeta: '/assets/captures/',
    captures: [
      { fitxer: 'screen-bosc.png', alt: 'Partida al projector en un mapa de bosc, amb el marcador al costat' },
      { fitxer: 'screen-mecaniques.png', alt: 'Mapa de volcà amb el cercle de la tempesta, power-ups i les baixes al marcador' },
      { fitxer: 'screen-desert.png', alt: 'Mapa de desert amb parets de pedra i cactus' },
      { fitxer: 'screen-neu.png', alt: 'Mapa nevat vist des de dalt' },
      { fitxer: 'play-bosc.png', alt: 'Periscopi 3D al mòbil en un bosc, amb el joystick, el botó FOC i el minimapa' },
      { fitxer: 'play-cremant.png', alt: 'Periscopi al mòbil amb el tanc en flames i el botó APAGA de l\'extintor' }
    ],
    trailer: '',
    codi: /^[A-Z]{4}$/,
    disponible: true
  },
  {
    id: 'ales',
    nom: 'Ales de Cendra',
    frase: 'Combat aeri al projector. El teu mòbil és la cabina.',
    descripcio: 'Vola sobre un món de cendra en 3D i tomba els altres avions. Al mòbil veus la cabina en primera persona i pilotes inclinant-lo. El primer impacte t\'encén: apaga el foc amb l\'extintor o caus. Tria entre 4 modes: Clàssica, Equips, Rei del turó i Caos.',
    jugadors: '2–8 jugadors',
    accent: '#ff7a3d',
    screenUrl: '/ales/screen',
    playUrl: '/ales/play?code=',
    infoUrl: '/ales',
    carpeta: '/assets/jocs/ales/',
    captures: [],
    trailer: '',
    codi: /^[A-Z]{4}$/,
    disponible: true
  },
  {
    id: 'kart',
    nom: 'Turbo Kart',
    frase: 'Curses de karts en 3D. El teu mòbil és el volant.',
    descripcio: 'Tria kart i pilot i corre 3 voltes en 5 circuits, del bosc al volcà. Agafa caixes amb turbos, míssils, oli i escuts. El projector retransmet la cursa amb càmeres de televisió.',
    jugadors: '2–10 jugadors',
    accent: '#42d4f4',
    screenUrl: KART_URL + '/screen',
    playUrl: KART_URL + '/play?code=',
    infoUrl: null,
    carpeta: '/assets/jocs/kart/',
    captures: [],
    trailer: '',
    codi: /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/,
    disponible: !!KART_URL
  }
];
