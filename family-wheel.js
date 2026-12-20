'use strict';

const crypto = require('crypto');
const sharp = require('sharp');

const FAMILIES = [
  { name: 'Asterion', color: '#d9a441', base: 18, bonus: { intelligence: 2, luck: 2 }, trait: 'Sang des érudits : meilleure intuition et affinité magique.' },
  { name: 'Valtor', color: '#b94b4b', base: 17, bonus: { strength: 3, defense: 1 }, trait: 'Lignée des gardiens : force et résistance accrues.' },
  { name: 'Sylvaris', color: '#4b9b72', base: 17, bonus: { agility: 2, luck: 2 }, trait: 'Héritage sylvestre : mobilité et instinct.' },
  { name: 'Nocteris', color: '#7655ad', base: 16, bonus: { intelligence: 2, agility: 1, luck: 1 }, trait: 'Lignée voilée : perception et ruse.' },
  { name: 'Drakhen', color: '#c66a35', base: 16, bonus: { strength: 2, defense: 2 }, trait: 'Sang draconique : puissance et endurance.' },
  { name: 'Elaris', color: '#438bb8', base: 16, bonus: { intelligence: 1, agility: 1, defense: 1, luck: 1 }, trait: 'Ancienne maison : équilibre et adaptabilité.' }
];

function pickFamily(luck = 0) {
  const safeLuck = Math.max(0, Math.min(100, Number(luck) || 0));
  // Luck changes the odds but never guarantees a specific lineage.
  const weights = FAMILIES.map(f => Math.max(1, f.base + Math.floor(safeLuck / 12) * (f.name === 'Asterion' || f.name === 'Sylvaris' ? 1 : 0)));
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = crypto.randomInt(total);
  for (let i = 0; i < FAMILIES.length; i++) {
    if (roll < weights[i]) return { ...FAMILIES[i], roll: roll + 1, total, weights };
    roll -= weights[i];
  }
  return { ...FAMILIES[FAMILIES.length - 1], roll: total, total, weights };
}

async function renderWheel(selected) {
  const size = 900, cx = 450, cy = 450, radius = 390;
  const sectors = FAMILIES.map((f, i) => {
    const a0 = (-90 + i * 60) * Math.PI / 180;
    const a1 = (-90 + (i + 1) * 60) * Math.PI / 180;
    const x0 = cx + radius * Math.cos(a0), y0 = cy + radius * Math.sin(a0);
    const x1 = cx + radius * Math.cos(a1), y1 = cy + radius * Math.sin(a1);
    const mid = (a0 + a1) / 2;
    const tx = cx + 245 * Math.cos(mid), ty = cy + 245 * Math.sin(mid);
    return '<path d="M '+cx+' '+cy+' L '+x0+' '+y0+' A '+radius+' '+radius+' 0 0 1 '+x1+' '+y1+' Z" fill="'+f.color+'" stroke="#101827" stroke-width="8"/><text x="'+tx+'" y="'+ty+'" fill="#fff" font-size="28" font-weight="700" text-anchor="middle" dominant-baseline="middle">'+f.name+'</text>';
  }).join('');
  const index = FAMILIES.findIndex(f => f.name === selected.name);
  const rotation = -index * 60 - 30;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><circle cx="450" cy="450" r="420" fill="#101827"/><g transform="rotate('+rotation+' 450 450)">'+sectors+'</g><circle cx="450" cy="450" r="72" fill="#f8fafc" stroke="#101827" stroke-width="12"/><path d="M 450 8 L 420 70 L 480 70 Z" fill="#f8fafc" stroke="#101827" stroke-width="8"/></svg>';
  return sharp(Buffer.from(svg)).png().toBuffer();
}

module.exports = { FAMILIES, pickFamily, renderWheel };
