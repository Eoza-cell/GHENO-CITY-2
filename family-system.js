const crypto = require('crypto');
const sharp = require('sharp');

// Familles d'Aetheris : tirage aléatoire sécurisé, sans mise ni monnaie.
const FAMILIES = [
  { name: 'Aurelius', rarity: 'Commun', weight: 1, bonus: { intelligence: 8, luck: 4 }, gift: 'Mémoire des anciens', effect: 'Les études et les énigmes sont plus faciles.' },
  { name: 'Valemont', rarity: 'Commun', weight: 1, bonus: { defense: 8, health: 10 }, gift: 'Sang résistant', effect: 'Meilleure résistance aux épreuves.' },
  { name: 'Kurogane', rarity: 'Commun', weight: 1, bonus: { strength: 8, defense: 4 }, gift: 'Héritage martial', effect: 'Meilleure maîtrise des efforts physiques.' },
  { name: 'Sylvaris', rarity: 'Inhabituel', weight: 1, bonus: { agility: 10, intelligence: 5 }, gift: 'Pas sylvestre', effect: 'Avantage lors des déplacements et explorations.' },
  { name: 'Nocteris', rarity: 'Inhabituel', weight: 1, bonus: { agility: 8, luck: 8 }, gift: 'Instinct nocturne', effect: 'Meilleure intuition dans les situations incertaines.' },
  { name: 'Drakhen', rarity: 'Rare', weight: 1, bonus: { strength: 12, health: 15, defense: 8 }, gift: 'Lignée draconique', effect: 'Puissance et endurance supérieures.' },
  { name: 'Seraphiel', rarity: 'Épique', weight: 1, bonus: { intelligence: 14, mana: 15, luck: 10 }, gift: 'Éclat céleste', effect: 'Affinité avec les arts et phénomènes éthériques.' },
  { name: 'Abyssor', rarity: 'Légendaire', weight: 1, bonus: { strength: 15, agility: 12, intelligence: 12, luck: 15 }, gift: 'Héritage primordial', effect: 'Une lignée rare dont les choix peuvent changer le destin.' }
];

const RARITY_BANDS = [
  { name: 'Commun', weight: 5600 },
  { name: 'Inhabituel', weight: 2600 },
  { name: 'Rare', weight: 1200 },
  { name: 'Épique', weight: 500 },
  { name: 'Légendaire', weight: 100 }
];

function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

function drawFamily(luck = 0) {
  // La chance augmente légèrement les chances de rareté, sans garantir un résultat.
  const luckFactor = clamp(Number(luck) || 0, 0, 100) / 100;
  const rareBoost = Math.round(luckFactor * 900);
  const bands = RARITY_BANDS.map((band, index) => ({
    ...band,
    weight: index === 0 ? band.weight - rareBoost :
      index === 1 ? band.weight + Math.round(rareBoost * 0.25) :
      index === 2 ? band.weight + Math.round(rareBoost * 0.35) :
      index === 3 ? band.weight + Math.round(rareBoost * 0.25) :
      band.weight + Math.round(rareBoost * 0.15)
  }));
  const total = bands.reduce((sum, band) => sum + band.weight, 0);
  let roll = crypto.randomInt(total);
  let rarity = bands[bands.length - 1].name;
  for (const band of bands) {
    if (roll < band.weight) { rarity = band.name; break; }
    roll -= band.weight;
  }
  const candidates = FAMILIES.filter(f => f.rarity === rarity);
  return candidates[crypto.randomInt(candidates.length)];
}

function wheelSvg(selectedName) {
  const colors = ['#284b63','#3c6e71','#d9a441','#6c4f83','#8d4b55','#386641','#735d78','#bc6c25'];
  const cx = 480, cy = 480, radius = 410;
  const slices = FAMILIES.map((family, i) => {
    const start = (-90 + i * 45) * Math.PI / 180;
    const end = (-90 + (i + 1) * 45) * Math.PI / 180;
    const x1 = cx + radius * Math.cos(start), y1 = cy + radius * Math.sin(start);
    const x2 = cx + radius * Math.cos(end), y2 = cy + radius * Math.sin(end);
    const mid = (start + end) / 2;
    const tx = cx + 270 * Math.cos(mid), ty = cy + 270 * Math.sin(mid);
    const active = family.name === selectedName;
    return '<path d="M '+cx+' '+cy+' L '+x1.toFixed(1)+' '+y1.toFixed(1)+' A '+radius+' '+radius+' 0 0 1 '+x2.toFixed(1)+' '+y2.toFixed(1)+' Z" fill="'+colors[i]+'" stroke="#f7e7bd" stroke-width="5"/>' +
      '<text x="'+tx.toFixed(1)+'" y="'+ty.toFixed(1)+'" text-anchor="middle" dominant-baseline="middle" fill="#fff" font-size="27" font-weight="700">'+family.name+'</text>' +
      (active ? '<circle cx="'+tx.toFixed(1)+'" cy="'+ty.toFixed(1)+'" r="66" fill="none" stroke="#ffe08a" stroke-width="10"/>' : '');
  }).join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="960" viewBox="0 0 960 960"><defs><radialGradient id="bg"><stop stop-color="#243447"/><stop offset="1" stop-color="#080d18"/></radialGradient></defs><rect width="960" height="960" fill="url(#bg)"/><circle cx="480" cy="480" r="440" fill="#d6b36a"/>'+slices+'<circle cx="480" cy="480" r="92" fill="#101827" stroke="#f7e7bd" stroke-width="12"/><text x="480" y="470" text-anchor="middle" fill="#fff" font-size="30" font-weight="700">DESTIN</text><text x="480" y="510" text-anchor="middle" fill="#e9c979" font-size="20">AETHERIS</text><path d="M480 15 L450 75 L510 75 Z" fill="#ffe08a" stroke="#101827" stroke-width="5"/></svg>';
}

async function buildFamilyWheel(selectedName) {
  return sharp(Buffer.from(wheelSvg(selectedName))).png().toBuffer();
}

async function rollAndApplyFamily(player) {
  if (!player) throw new Error('Personnage introuvable.');
  if (player.family && player.family !== 'Aucune') return { alreadyAssigned: true, family: FAMILIES.find(f => f.name === player.family) || null };
  const family = drawFamily(player.luck);
  const caps = { '∆':400, F:50, E:100, D:150, C:250, B:400, 'A-':500, A:600, 'A+':750, 'S-':900, S:1100, 'S+':1400, SS:1800, SSS:2400, EX:5000 };
  const cap = caps[String(player.rank || 'F').toUpperCase()] || 50;
  const updates = { family: family.name };
  for (const [stat, amount] of Object.entries(family.bonus)) {
    if (stat === 'health') updates.maxHealth = Math.min(cap * 5, Number(player.maxHealth || 100) + amount);
    else if (stat === 'mana') updates.maxMana = Math.min(cap * 5, Number(player.maxMana || 100) + amount);
    else updates[stat] = Math.min(cap, Number(player[stat] || 0) + amount);
  }
  if (updates.maxHealth) updates.health = Math.min(updates.maxHealth, Number(player.health || 100) + family.bonus.health);
  if (updates.maxMana) updates.mana = Math.min(updates.maxMana, Number(player.mana || 100) + family.bonus.mana);
  await player.update(updates);
  await player.reload();
  return { alreadyAssigned: false, family, wheel: await buildFamilyWheel(family.name) };
}

module.exports = { FAMILIES, drawFamily, buildFamilyWheel, rollAndApplyFamily };
