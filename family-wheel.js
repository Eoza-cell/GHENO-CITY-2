'use strict';

const crypto = require('crypto');
const sharp = require('sharp');

const FAMILIES = [
  { name: 'Evon', color: '#b58a42', weight: 24, bonus: { intelligence: 2, luck: 2 }, trait: 'Maison des archivistes et diplomates : mémoire, influence et lecture des intrigues.', seat: 'Domaine d’Ambrelune', status: 'Grande maison noble' },
  { name: 'Katsu', color: '#b64242', weight: 22, bonus: { strength: 2, agility: 2 }, trait: 'Maison des maîtres d’armes : discipline, maîtrise martiale et tradition du duel.', seat: 'Forteresse de Kurogane', status: 'Grande maison noble' },
  { name: 'Valerion', color: '#477fae', weight: 20, bonus: { defense: 2, intelligence: 2 }, trait: 'Maison des stratèges et gardiens : tactique, commandement et protection du royaume.', seat: 'Palais de Valerion', status: 'Grande maison noble' },
  { name: 'Gheno', color: '#d7b95c', weight: 8, bonus: { strength: 1, defense: 2, luck: 1 }, trait: 'Maison royale d’Elion : héritage du trône, devoir dynastique et accès aux audiences royales.', seat: 'Palais Royal d’Eldoria', status: 'Maison royale' },
  { name: 'Auremont', color: '#668c62', weight: 14, bonus: { agility: 2, luck: 1 }, trait: 'Maison des intendants et maîtres des routes : réseau, mobilité et logistique.', seat: 'Manoir des Hautes-Routes', status: 'Maison noble' },
  { name: 'Solmire', color: '#8063a8', weight: 12, bonus: { intelligence: 2, defense: 1 }, trait: 'Maison des érudits de l’Éther : recherche, savoir ancien et protection rituelle.', seat: 'Tour de Solmire', status: 'Maison noble' }
];

const NO_FAMILY = {
  name: 'Aucune',
  color: '#596273',
  weight: 75,
  bonus: {},
  trait: 'Tu es né sans appartenance à une maison noble. Ton nom et ton avenir ne dépendent d’aucune lignée.',
  seat: 'Origine libre',
  status: 'Sans famille noble'
};

function pickFamily() {
  // Tirage cryptographiquement aléatoire : 75 % sans famille, 25 % répartis entre les maisons.
  const roll = crypto.randomInt(10000);
  if (roll < 7500) return { ...NO_FAMILY, roll: roll + 1, total: 10000, probability: 75 };
  const nobleRoll = roll - 7500;
  const totalWeight = FAMILIES.reduce((sum, family) => sum + family.weight, 0);
  let cursor = Math.floor((nobleRoll / 2500) * totalWeight);
  for (const family of FAMILIES) {
    if (cursor < family.weight) {
      return { ...family, roll: roll + 1, total: 10000, probability: family.weight / totalWeight * 25 };
    }
    cursor -= family.weight;
  }
  const last = FAMILIES[FAMILIES.length - 1];
  return { ...last, roll: roll + 1, total: 10000, probability: last.weight / totalWeight * 25 };
}

async function renderWheel(selected) {
  const size = 1000, cx = 500, cy = 500, radius = 430;
  const segments = [{ ...NO_FAMILY, weight: 75 }, ...FAMILIES.map(f => ({ ...f, weight: f.weight / FAMILIES.reduce((s, x) => s + x.weight, 0) * 25 }))];
  const total = segments.reduce((s, x) => s + x.weight, 0);
  let cursor = -90;
  const sectorMarkup = segments.map((segment) => {
    const sweep = segment.weight / total * 360;
    const a0 = cursor * Math.PI / 180;
    const a1 = (cursor + sweep) * Math.PI / 180;
    const x0 = cx + radius * Math.cos(a0), y0 = cy + radius * Math.sin(a0);
    const x1 = cx + radius * Math.cos(a1), y1 = cy + radius * Math.sin(a1);
    const large = sweep > 180 ? 1 : 0;
    const mid = (cursor + sweep / 2) * Math.PI / 180;
    const tx = cx + 275 * Math.cos(mid), ty = cy + 275 * Math.sin(mid);
    const label = segment.name === 'Aucune' ? 'SANS FAMILLE' : segment.name.toUpperCase();
    const fontSize = segment.name === 'Aucune' ? 30 : 25;
    const path = '<path d="M '+cx+' '+cy+' L '+x0+' '+y0+' A '+radius+' '+radius+' 0 '+large+' 1 '+x1+' '+y1+' Z" fill="'+segment.color+'" stroke="#111827" stroke-width="7"/>';
    const text = '<text x="'+tx+'" y="'+ty+'" fill="#fff" font-family="Arial,sans-serif" font-size="'+fontSize+'" font-weight="700" text-anchor="middle" dominant-baseline="middle">'+label+'</text>';
    cursor += sweep;
    return path + text;
  }).join('');

  const selectedIndex = segments.findIndex(s => s.name === selected.name);
  const before = segments.slice(0, selectedIndex).reduce((s, x) => s + x.weight / total * 360, 0);
  const selectedSweep = segments[selectedIndex].weight / total * 360;
  const targetCenter = before + selectedSweep / 2;
  const rotation = 360 * 5 + (360 - targetCenter);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'"><defs><filter id="shadow"><feGaussianBlur stdDeviation="9"/></filter></defs><circle cx="500" cy="500" r="475" fill="#070b14"/><circle cx="500" cy="500" r="450" fill="#202b3d" stroke="#d5b66b" stroke-width="12"/><g transform="rotate('+rotation+' 500 500)">'+sectorMarkup+'</g><circle cx="500" cy="500" r="92" fill="#f7f1df" stroke="#101827" stroke-width="15"/><text x="500" y="490" fill="#172033" font-family="Arial,sans-serif" font-size="25" font-weight="900" text-anchor="middle">ATR</text><text x="500" y="525" fill="#172033" font-family="Arial,sans-serif" font-size="15" font-weight="700" text-anchor="middle">DESTIN</text><path d="M 500 14 L 462 95 L 538 95 Z" fill="#f8e7ad" stroke="#111827" stroke-width="9"/></svg>';
  return sharp(Buffer.from(svg)).png().toBuffer();
}

module.exports = { FAMILIES, NO_FAMILY, pickFamily, renderWheel };
