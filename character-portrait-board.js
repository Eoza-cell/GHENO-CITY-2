const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { getSubjectCutout } = require('./character-cutout');

const ROOT = path.join(__dirname, 'assets', 'atr_v2');
const LIMIT = 6;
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
    label: slug.replace(/-/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()),
    file: path.join(ROOT, 'atr_v2_npcs_' + slug + '.webp')
  }));
}

function esc(value) {
  return String(value || '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  }[ch]));
}

async function buildCharacterPortraitBoard() {
  const choices = getCharacterPortraitChoices();
  if (!choices.length) return { buffer: null, choices: [] };

  // A portrait studio: isolated characters on a transparent cutout layer,
  // not six rectangular source photos with their original scenery.
  const width = 1440, height = 1180;
  const cardW = 438, cardH = 478;
  const gapX = 24, gapY = 24, startX = 39, startY = 154;
  const header = Buffer.from(`
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop stop-color="#050914"/><stop offset=".52" stop-color="#101a32"/><stop offset="1" stop-color="#1b1030"/>
        </linearGradient>
        <linearGradient id="line"><stop stop-color="#65f5df"/><stop offset="1" stop-color="#b28aff"/></linearGradient>
        <radialGradient id="ambient"><stop stop-color="#56e9dc" stop-opacity=".2"/><stop offset="1" stop-color="#56e9dc" stop-opacity="0"/></radialGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#bg)"/>
      <circle cx="1220" cy="110" r="330" fill="url(#ambient)"/>
      <path d="M0 132H1440" stroke="url(#line)" stroke-width="3"/>
      <text x="46" y="57" fill="#f6f8ff" font-family="Arial" font-size="36" font-weight="700" letter-spacing="3">AFTER THE REBIRTH</text>
      <text x="48" y="101" fill="#a9bdd4" font-family="Arial" font-size="20" letter-spacing="2">ATELIER DE CRÉATION • CHOISIS TON APPARENCE</text>
      <text x="1390" y="67" text-anchor="end" fill="#65f5df" font-family="Arial" font-size="17" font-weight="700">PORTRAIT STUDIO / 02</text>
      <text x="1390" y="101" text-anchor="end" fill="#8295b4" font-family="Arial" font-size="14">PERSONNAGES DÉTOURÉS • FOND SUPPRIMÉ</text>
    </svg>`);

  const layers = [{ input: header, left: 0, top: 0 }];
  for (const choice of choices) {
    const col = (choice.number - 1) % 3;
    const row = Math.floor((choice.number - 1) / 3);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);

    const cutout = await getSubjectCutout(choice.file, 'portrait:' + choice.slug);
    const portrait = await sharp(cutout).rotate()
      .resize(390, 392, { fit: 'contain', position: 'centre' })
      .png().toBuffer();

    const card = Buffer.from(`
      <svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#65f5df"/><stop offset="1" stop-color="#b28aff"/></linearGradient>
          <radialGradient id="halo"><stop stop-color="#56e9dc" stop-opacity=".28"/><stop offset="1" stop-color="#56e9dc" stop-opacity="0"/></radialGradient>
          <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#07101d" stop-opacity="0"/><stop offset="1" stop-color="#07101d" stop-opacity=".96"/></linearGradient>
        </defs>
        <rect x="1" y="1" width="${cardW-2}" height="${cardH-2}" rx="24" fill="#081321" stroke="url(#edge)" stroke-width="2"/>
        <ellipse cx="219" cy="222" rx="188" ry="220" fill="url(#halo)"/>
        <path d="M22 22h42M22 22v42M416 22h-42M416 22v42M22 456h42M22 456v-42M416 456h-42M416 456v-42" fill="none" stroke="#d9fff9" stroke-width="3" opacity=".78"/>
        <path d="M18 408H420" stroke="url(#edge)" stroke-width="1.5" opacity=".75"/>
        <rect x="10" y="392" width="418" height="74" rx="0" fill="url(#floor)"/>
        <text x="28" y="438" fill="#f4f8ff" font-family="Arial" font-size="22" font-weight="700">${esc(choice.label)}</text>
        <text x="29" y="460" fill="#80a0b7" font-family="Arial" font-size="11" letter-spacing="2">APPARENCE DE RÉFÉRENCE</text>
      </svg>`);
    const number = Buffer.from(`
      <svg width="74" height="48" xmlns="http://www.w3.org/2000/svg">
        <rect x="1" y="1" width="72" height="46" rx="13" fill="#07101d" stroke="#65f5df" stroke-width="2"/>
        <text x="37" y="32" text-anchor="middle" fill="#f6ffff" font-family="Arial" font-size="22" font-weight="700">${String(choice.number).padStart(2, '0')}</text>
      </svg>`);

    // The card background is composed first; only the segmented person is
    // placed above it, preserving the alpha channel around hair and clothing.
    layers.push({ input: card, left: x, top: y });
    layers.push({ input: portrait, left: x + 24, top: y + 12 });
    layers.push({ input: number, left: x + cardW - 88, top: y + 18 });
  }

  const buffer = await sharp({
    create: { width, height, channels: 4, background: { r: 5, g: 9, b: 20, alpha: 1 } }
  }).composite(layers).jpeg({ quality: 93, mozjpeg: true }).toBuffer();

  return { buffer, choices };
}

module.exports = { getCharacterPortraitChoices, buildCharacterPortraitBoard };
