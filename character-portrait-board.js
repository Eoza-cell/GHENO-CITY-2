const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.join(__dirname, 'assets', 'atr_v2');
const LIMIT = 6;

function getCharacterPortraitChoices() {
  if (!fs.existsSync(ROOT)) return [];
  return fs.readdirSync(ROOT)
    .filter(file => /^atr_v2_npcs_[a-z0-9-]+\\.webp$/i.test(file))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .slice(0, LIMIT)
    .map((file, index) => ({
      number: index + 1,
      slug: file.replace(/^atr_v2_npcs_/, '').replace(/\\.webp$/i, ''),
      file: path.join(ROOT, file)
    }));
}

async function buildCharacterPortraitBoard() {
  const choices = getCharacterPortraitChoices();
  if (!choices.length) return { buffer: null, choices: [] };
  const width = 1200, height = 930, cardW = 360, cardH = 390, gap = 24;
  const startX = 36, startY = 150;
  const baseSvg = Buffer.from(`
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x2="1" y2="1"><stop stop-color="#07101d"/><stop offset="1" stop-color="#160b25"/></linearGradient>
        <linearGradient id="accent"><stop stop-color="#45f4d4"/><stop offset="1" stop-color="#a56cff"/></linearGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#bg)"/>
      <path d="M0 130 H1200" stroke="url(#accent)" stroke-width="2" opacity=".7"/>
      <text x="60" y="66" fill="#f4f7ff" font-size="34" font-family="Arial" font-weight="bold" letter-spacing="4">ATR • ARCHIVES DES VISAGES</text>
      <text x="60" y="105" fill="#8da6c7" font-size="19" font-family="Arial">Choisis un portrait de référence pour ton personnage</text>
    </svg>`);
  const layers = [{ input: baseSvg, left: 0, top: 0 }];
  for (const choice of choices) {
    const col = (choice.number - 1) % 3, row = Math.floor((choice.number - 1) / 3);
    const x = startX + col * (cardW + gap), y = startY + row * (cardH + 24);
    const portrait = await sharp(choice.file).rotate().resize(cardW - 20, 315, { fit: 'cover', position: 'attention' }).png().toBuffer();
    const frame = Buffer.from(`
      <svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
        <rect x="1" y="1" width="${cardW - 2}" height="${cardH - 2}" rx="20" fill="#0b1423" stroke="#4debd5" stroke-width="2"/>
        <rect x="10" y="10" width="${cardW - 20}" height="315" rx="14" fill="none" stroke="#a56cff" stroke-width="2" opacity=".65"/>
        <rect x="10" y="332" width="${cardW - 20}" height="46" rx="10" fill="#111f32"/>
        <text x="30" y="363" fill="#ffffff" font-size="22" font-family="Arial" font-weight="bold">PORTRAIT ${String(choice.number).padStart(2,'0')}</text>
      </svg>`);
    layers.push({ input: portrait, left: x + 10, top: y + 10 });
    layers.push({ input: frame, left: x, top: y });
  }
  const buffer = await sharp({ create: { width, height, channels: 4, background: { r: 5, g: 9, b: 20, alpha: 1 } } })
    .composite(layers).jpeg({ quality: 90 }).toBuffer();
  return { buffer, choices };
}

module.exports = { getCharacterPortraitChoices, buildCharacterPortraitBoard };
