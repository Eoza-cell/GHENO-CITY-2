const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.join(__dirname, 'assets', 'atr_v2');
const LIMIT = 6;
// Curated starter faces: a deliberate visual mix instead of whichever filenames
// happen to sort first. Missing files are skipped and safely backfilled.
const STARTER_ROSTER = ['kael', 'lyra', 'nyx', 'zane', 'brynhild', 'noctis'];

function getCharacterPortraitChoices() {
  if (!fs.existsSync(ROOT)) return [];
  const available = new Set(fs.readdirSync(ROOT)
    .filter(file => /^atr_v2_npcs_[a-z0-9-]+\.webp$/i.test(file))
    .map(file => file.replace(/^atr_v2_npcs_/, '').replace(/\.webp$/i, '')));
  const roster = [
    ...STARTER_ROSTER.filter(slug => available.has(slug)),
    ...[...available].filter(slug => !STARTER_ROSTER.includes(slug)).sort()
  ];
  return roster.slice(0, LIMIT).map((slug, index) => ({
    number: index + 1,
    slug,
    file: path.join(ROOT, 'atr_v2_npcs_' + slug + '.webp')
  }));
}

function svgText(value) {
  return String(value || '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  }[ch]));
}

async function buildCharacterPortraitBoard() {
  const choices = getCharacterPortraitChoices();
  if (!choices.length) return { buffer: null, choices: [] };

  const width = 1200, height = 1010;
  const cardW = 352, cardH = 382, imageW = 324, imageH = 326;
  const gapX = 24, gapY = 24, startX = 36, startY = 164;
  const accent = '#61e8d5';
  const header = Buffer.from(`
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop stop-color="#050b16"/><stop offset=".55" stop-color="#101a31"/>
          <stop offset="1" stop-color="#21102e"/>
        </linearGradient>
        <linearGradient id="line"><stop stop-color="#61e8d5"/><stop offset="1" stop-color="#a77cff"/></linearGradient>
        <radialGradient id="glow"><stop stop-color="#5debd7" stop-opacity=".22"/><stop offset="1" stop-color="#5debd7" stop-opacity="0"/></radialGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#bg)"/>
      <circle cx="1060" cy="90" r="260" fill="url(#glow)"/>
      <path d="M0 138H1200" stroke="url(#line)" stroke-width="3" opacity=".9"/>
      <text x="42" y="58" fill="#f5f8ff" font-size="34" font-family="Arial" font-weight="700" letter-spacing="3">AFTER THE REBIRTH</text>
      <text x="44" y="101" fill="#a9bdd4" font-size="20" font-family="Arial" letter-spacing="2">ARCHIVES DES VISAGES • SÉLECTION INITIALE</text>
      <text x="1158" y="66" text-anchor="end" fill="#61e8d5" font-size="18" font-family="Arial" font-weight="700">IDENTITÉ VISUELLE / 01</text>
    </svg>`);

  const layers = [{ input: header, left: 0, top: 0 }];
  for (const choice of choices) {
    const col = (choice.number - 1) % 3;
    const row = Math.floor((choice.number - 1) / 3);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);

    const portrait = await sharp(choice.file).rotate()
      .resize(imageW, imageH, { fit: 'cover', position: 'attention' })
      .modulate({ brightness: 0.94, saturation: 1.08 })
      .png().toBuffer();

    const cardBase = Buffer.from(`
      <svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1">
            <stop stop-color="#61e8d5"/><stop offset="1" stop-color="#a77cff"/>
          </linearGradient>
          <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
            <stop offset=".55" stop-color="#07101d" stop-opacity="0"/>
            <stop offset="1" stop-color="#07101d" stop-opacity=".94"/>
          </linearGradient>
        </defs>
        <rect x="1" y="1" width="${cardW-2}" height="${cardH-2}" rx="20" fill="#081321" stroke="url(#edge)" stroke-width="2"/>
        <rect x="9" y="9" width="${imageW}" height="${imageH}" rx="14" fill="none" stroke="#d8fff9" stroke-opacity=".35"/>
        <rect x="9" y="265" width="${imageW}" height="70" rx="0" fill="url(#shade)"/>
        <path d="M20 26h34M20 26v34M332 26h-34M332 26v34" stroke="#e8fffb" stroke-width="3" fill="none"/>
        <rect x="18" y="346" width="316" height="25" rx="8" fill="#14243a"/>
        <text x="28" y="364" fill="#9db6cb" font-family="Arial" font-size="13" letter-spacing="1.5">PORTRAIT DE RÉFÉRENCE</text>
        <circle cx="310" cy="358" r="5" fill="#61e8d5"/>
      </svg>`);

    const numberTag = Buffer.from(`
      <svg width="82" height="48" xmlns="http://www.w3.org/2000/svg">
        <rect x="1" y="1" width="80" height="46" rx="12" fill="#07101d" fill-opacity=".94" stroke="#61e8d5" stroke-width="1.5"/>
        <text x="41" y="31" text-anchor="middle" fill="#f5ffff" font-family="Arial" font-size="23" font-weight="700">${String(choice.number).padStart(2, '0')}</text>
      </svg>`);

    layers.push({ input: portrait, left: x + 14, top: y + 14 });
    layers.push({ input: cardBase, left: x, top: y });
    layers.push({ input: numberTag, left: x + cardW - 96, top: y + 18 });
  }

  const buffer = await sharp({
    create: { width, height, channels: 4, background: { r: 5, g: 9, b: 20, alpha: 1 } }
  }).composite(layers).jpeg({ quality: 91, mozjpeg: true }).toBuffer();

  return { buffer, choices };
}

module.exports = { getCharacterPortraitChoices, buildCharacterPortraitBoard };
