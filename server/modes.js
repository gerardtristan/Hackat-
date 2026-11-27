// Configuració de cada mode de joc: game.js només llegeix aquests paràmetres (cap if per nom de mode)
// fire: el 1r impacte encén (false = 1 impacte mata) · rounds: false = sense rondes (Rei)
// respawn: s per reaparèixer (0 = no es reapareix) · zone: turó del Rei · teams: groc contra blau
const base = {
  fire: true, bulletSpeed: 260, bounces: 1, maxBullets: 3, powerups: true, storm: true,
  rounds: true, winScore: 5, teams: false, respawn: 0, zone: false,
};

module.exports = {
  classica: { ...base },
  equips: { ...base, teams: true },
  rei: { ...base, storm: false, rounds: false, winScore: 30, respawn: 3, zone: true },
  caos: { ...base, fire: false, bulletSpeed: 320, bounces: 4, maxBullets: 5, powerups: false, storm: false },
};
