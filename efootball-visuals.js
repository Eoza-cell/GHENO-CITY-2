const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, 'assets', 'efootball', 'deco');

const VISUALS = {
  stade: { file: '01-stade-neon.webp', title: 'Stade néon', description: 'Visuel d’ambiance pour les annonces de ligue.' },
  ballon: { file: '02-ballon-dore.webp', title: 'Ballon doré', description: 'Visuel des défis et matchs importants.' },
  tactique: { file: '03-terrain-tactique.webp', title: 'Terrain tactique', description: 'Visuel des tactiques et compositions.' },
  frappe: { file: '04-frappe-de-feu.webp', title: 'Frappe de feu', description: 'Visuel des buts et actions décisives.' },
  trophee: { file: '05-trophee.webp', title: 'Trophée', description: 'Visuel des champions et tournois.' },
  maillot: { file: '06-maillot-10.webp', title: 'Maillot numéro 10', description: 'Visuel des profils et joueurs vedettes.' },
  cartes: { file: '07-cartes-joueurs.webp', title: 'Cartes joueurs', description: 'Visuel du marché et des cartes eFootball.' },
  but: { file: '08-but-filet.webp', title: 'But et filet', description: 'Visuel des résultats de match.' },
  recompenses: { file: '09-recompenses.webp', title: 'Récompenses', description: 'Visuel des bonus et récompenses.' },
  banniere: { file: '10-banniere-moderne.webp', title: 'Bannière moderne', description: 'Bannière principale de la ligue.' },
};

function getVisualPath(key) {
  const visual = VISUALS[String(key || '').toLowerCase()];
  if (!visual) return null;
  const filePath = path.join(ROOT, visual.file);
  return fs.existsSync(filePath) ? filePath : null;
}

function listVisuals() {
  return Object.entries(VISUALS).map(([key, visual]) => ({
    key, ...visual, available: fs.existsSync(path.join(ROOT, visual.file)),
  }));
}

async function sendVisual(sock, chatId, key, quoted) {
  const visual = VISUALS[String(key || '').toLowerCase()];
  if (!visual) {
    await sock.sendMessage(chatId, {
      text: 'Visuel inconnu. Tape /visuels pour voir les visuels disponibles.',
    }, quoted ? { quoted } : {});
    return false;
  }

  const filePath = getVisualPath(key);
  if (!filePath) {
    await sock.sendMessage(chatId, {
      text: `Le visuel « ${visual.title} » est référencé, mais son fichier n’est pas encore installé dans assets/efootball/deco/.`,
    }, quoted ? { quoted } : {});
    return false;
  }

  await sock.sendMessage(chatId, {
    image: fs.readFileSync(filePath),
    caption: `⚽ *eFOOTBALL ARISE — ${visual.title.toUpperCase()}*\n${visual.description}`,
  }, quoted ? { quoted } : {});
  return true;
}

module.exports = { VISUALS, getVisualPath, listVisuals, sendVisual };
