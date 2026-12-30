'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const sharp = require('sharp');

const ARCHIVE = path.join(__dirname, 'AETHERYS_visual_pack_for_GHENO_CITY_2.zip');
const ROOT = path.join(__dirname, 'assets', 'world');
const PAGES = path.join(ROOT, 'pages');
const MANIFEST = path.join(ROOT, 'manifest.json');
const MAX_IMAGE_COUNT = 160;
const MAX_FILE_BYTES = 24 * 1024 * 1024;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);

let cachedManifest = null;

const V2_ARCHIVE = path.join(__dirname, 'ATR-Aetheris-Visual-Pack-V2.zip');
const V2_ROOT = path.join(__dirname, 'assets', 'atr_v2');

function normalizeAssetName(value = '') {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function getAtrV2Asset(category, name) {
  const safeCategory = ['world', 'npcs', 'bosses'].includes(category) ? category : null;
  const slug = normalizeAssetName(name);
  if (!safeCategory || !slug) return null;
  const file = path.join(V2_ROOT, 'atr_v2_' + safeCategory + '_' + slug + '.webp');
  return fs.existsSync(file) ? file : null;
}

async function prepareAtrV2VisualPack() {
  if (!fs.existsSync(V2_ARCHIVE)) {
    const committedAssets = fs.existsSync(V2_ROOT)
      ? fs.readdirSync(V2_ROOT).filter(name => /^atr_v2_(world|npcs|bosses)_[a-z0-9-]+\.webp$/i.test(name)).length
      : 0;
    if (committedAssets > 0) {
      console.log('[ATR V2] ' + committedAssets + ' image(s) déjà présentes dans le dépôt ; extraction ZIP non nécessaire.');
      return { extracted: 0, available: true, existing: committedAssets };
    }
    console.warn('[ATR V2] Aucun pack extrait : les assets AETHERYS existants restent disponibles.');
    return { extracted: 0, available: false };
  }
  try {
    const archive = await fs.promises.readFile(V2_ARCHIVE);
    const entries = readZipEntries(archive).filter(entry => entry.name.endsWith('.webp'));
    if (!entries.length) throw new Error('Aucune image WEBP dans le pack ATR V2.');
    await fs.promises.mkdir(V2_ROOT, { recursive: true });
    let extractedCount = 0;
    for (const entry of entries) {
      const filename = path.basename(entry.name);
      if (!/^atr_v2_(world|npcs|bosses)_[a-z0-9-]+\.webp$/i.test(filename)) continue;
      const destination = path.join(V2_ROOT, filename);
      if (fs.existsSync(destination)) continue;
      await fs.promises.writeFile(destination, extractEntry(archive, entry));
      extractedCount++;
    }
    console.log('[ATR V2] ' + extractedCount + ' nouvelle(s) image(s) extraite(s), anciens assets conservés.');
    return { extracted: extractedCount, available: true };
  } catch (error) {
    console.error('[ATR V2] Extraction impossible, assets AETHERYS préservés :', error.message);
    return { extracted: 0, available: false, error: error.message };
  }
}

function safeImageName(name) {
  const normalized = String(name || '').replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || normalized.split('/').includes('..')) return false;
  return IMAGE_EXTENSIONS.has(path.extname(normalized).toLowerCase());
}

function readZipEntries(buffer) {
  const min = Math.max(0, buffer.length - 0x10000 - 22);
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < min || eocd < 0) throw new Error('Fin de répertoire ZIP introuvable.');
  const count = buffer.readUInt16LE(eocd + 10);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);
  if (count > 1000 || directoryOffset >= buffer.length) throw new Error('Répertoire ZIP invalide.');

  const entries = [];
  let cursor = directoryOffset;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const nameBytes = buffer.subarray(cursor + 46, cursor + 46 + nameLength);
    const name = nameBytes.toString((flags & 0x800) ? 'utf8' : 'latin1');

    if (safeImageName(name) && !(flags & 1) && [0, 8].includes(method) &&
        uncompressedSize > 0 && uncompressedSize <= MAX_FILE_BYTES &&
        compressedSize <= MAX_FILE_BYTES && localOffset < buffer.length) {
      entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return entries.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  ).slice(0, MAX_IMAGE_COUNT);
}

function sourcePageNumber(name, fallbackIndex) {
  const match = path.basename(name).match(/page[-_ ]*0*(\d+)/i);
  return match ? Number(match[1]) : fallbackIndex + 1;
}

function extractEntry(buffer, entry) {
  const offset = entry.localOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw new Error('En-tête ZIP local invalide pour ' + entry.name);
  }
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > buffer.length) throw new Error('Données ZIP tronquées pour ' + entry.name);
  const compressed = buffer.subarray(start, end);
  const output = entry.method === 0 ? Buffer.from(compressed) : zlib.inflateRawSync(compressed);
  if (output.length !== entry.uncompressedSize) throw new Error('Taille ZIP incohérente pour ' + entry.name);
  return output;
}

async function prepareAetherysVisualPack() {
  await prepareAtrV2VisualPack();
  if (!fs.existsSync(ARCHIVE)) {
    console.warn('[AETHERYS VISUALS] Pack visuel absent : les visuels locaux déjà présents restent disponibles.');
    return { extracted: 0, available: false };
  }

  try {
    fs.mkdirSync(PAGES, { recursive: true });
    const archive = await fs.promises.readFile(ARCHIVE);
    const entries = readZipEntries(archive);
    if (!entries.length) throw new Error('Aucune image exploitable trouvée dans le pack.');

    // Certaines planches hors périmètre ne sont pas importées.
    const safeEntries = entries
      .map((entry, index) => ({ entry, pageNumber: sourcePageNumber(entry.name, index) }))
      .filter(item => ![79, 80].includes(item.pageNumber));

    await fs.promises.rm(PAGES, { recursive: true, force: true });
    await fs.promises.mkdir(PAGES, { recursive: true });
    const portraitsDir = path.join(ROOT, 'portraits');
    await fs.promises.rm(portraitsDir, { recursive: true, force: true });
    await fs.promises.mkdir(portraitsDir, { recursive: true });
    const pages = [];
    let totalBytes = 0;
    for (const { entry, pageNumber } of safeEntries) {
      if (totalBytes + entry.uncompressedSize > MAX_TOTAL_BYTES) {
        console.warn('[AETHERYS VISUALS] Limite de taille atteinte, fin de l’extraction.');
        break;
      }
      try {
        const extracted = extractEntry(archive, entry);
        const image = await sharp(extracted).rotate().jpeg({ quality: 90 }).toBuffer();
        const filename = 'page-' + String(pageNumber).padStart(3, '0') + '.jpg';
        const destination = path.join(PAGES, filename);
        await fs.promises.writeFile(destination, image);
        pages.push({ page: pageNumber, source: entry.name, file: path.relative(__dirname, destination).replace(/\\/g, '/'), bytes: image.length });
        totalBytes += image.length;
      } catch (error) {
        console.warn('[AETHERYS VISUALS] Image ignorée (' + entry.name + '): ' + error.message);
      }
    }

    const manifest = {
      source: path.basename(ARCHIVE),
      extractedAt: new Date().toISOString(),
      count: pages.length,
      pages
    };
    await fs.promises.writeFile(MANIFEST, JSON.stringify(manifest, null, 2));
    cachedManifest = manifest;
    for (const portrait of [{ page: 9, file: 'darius-freindry.jpg' }, { page: 39, file: 'elysia-von-argentia.jpg' }]) {
      const source = pages.find(item => item.page === portrait.page);
      if (!source) continue;
      const sourcePath = path.join(__dirname, source.file);
      try {
        const metadata = await sharp(sourcePath).metadata();
        const cropWidth = Math.max(1, Math.floor((metadata.width || 1600) * 0.47));
        await sharp(sourcePath)
          .extract({ left: 0, top: 0, width: cropWidth, height: metadata.height || 1067 })
          .resize({ height: 1100, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 88 })
          .toFile(path.join(portraitsDir, portrait.file));
      } catch (error) {
        console.warn('[AETHERYS VISUALS] Portrait non préparé (' + portrait.file + '): ' + error.message);
      }
    }
    console.log('[AETHERYS VISUALS] ' + pages.length + ' images du pack chargées dans assets/world/pages/.');
    return { extracted: pages.length, available: pages.length > 0 };
  } catch (error) {
    console.error('[AETHERYS VISUALS] Extraction ignorée sans bloquer le bot :', error.message);
    return { extracted: 0, available: false, error: error.message };
  }
}

function getManifest() {
  if (cachedManifest) return cachedManifest;
  try {
    cachedManifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    return cachedManifest;
  } catch {
    return null;
  }
}

function getPageAsset(pageNumber) {
  if ([79, 80].includes(Number(pageNumber))) return null;
  const manifest = getManifest();
  const entry = manifest?.pages?.find(item => item.page === Number(pageNumber));
  if (!entry) return null;
  const file = path.join(__dirname, entry.file);
  return fs.existsSync(file) ? file : null;
}

function normalize(value = '') {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function getNpcPortrait(npc) {
  const rawName = normalize(npc?.name);
  const candidates = [rawName, normalize(npc?.role)].filter(Boolean);
  for (const candidate of candidates) {
    const exact = getAtrV2Asset('npcs', candidate);
    if (exact) return exact;
  }

  // NPC records sometimes include a title or role around the canonical name.
  // Match only complete normalized name tokens against the 20 official V2 files.
  if (fs.existsSync(V2_ROOT)) {
    const files = fs.readdirSync(V2_ROOT)
      .filter(file => /^atr_v2_npcs_[a-z0-9-]+\.webp$/i.test(file));
    for (const file of files) {
      const slug = file.replace(/^atr_v2_npcs_/, '').replace(/\.webp$/i, '').replace(/-/g, ' ');
      const slugNorm = normalize(slug);
      if (candidates.some(candidate =>
        candidate === slugNorm ||
        candidate.startsWith(slugNorm + ' ') ||
        candidate.endsWith(' ' + slugNorm)
      )) return path.join(V2_ROOT, file);
    }
  }

  if (rawName.includes('darius') && rawName.includes('freindry')) {
    const file = path.join(ROOT, 'portraits', 'darius-freindry.jpg');
    return fs.existsSync(file) ? file : getPageAsset(9);
  }
  if (rawName.includes('elysia') && rawName.includes('argentia')) {
    const file = path.join(ROOT, 'portraits', 'elysia-von-argentia.jpg');
    return fs.existsSync(file) ? file : getPageAsset(39);
  }

  // The world contains hundreds of procedurally generated NPCs whose imageUrl
  // is intentionally null. Give them a stable, role-appropriate portrait from
  // the committed character pack instead of rendering an empty black card.
  const roleText = normalize([npc?.role, npc?.specialty, npc?.description].filter(Boolean).join(' '));
  const rolePortraits = [
    { test: /etudiant|professeur|enseignant|academ|mage|chercheur|eleve/, picks: ['lyra','nova','elia','zane'] },
    { test: /garde|soldat|capitaine|chevalier|milice|guerrier/, picks: ['captain-drake','brynhild','ryo'] },
    { test: /marchand|citoyen|artisan|forgeron|boutiquier|banquier/, picks: ['mama-elda','dorin','vera','mira'] },
    { test: /noble|prince|princesse|roi|reine|conseiller/, picks: ['alex','mia','orin'] },
    { test: /aventurier|mercenaire|voleur|assassin|explorateur|chasseur/, picks: ['kael','noctis','nyx','kai','kenji','yuki'] },
    { test: /pretre|pretresse|soigneur|guerisseur|medecin/, picks: ['elia','vera','mama-elda'] }
  ];
  const matchedRole = rolePortraits.find(entry => entry.test.test(roleText));
  const candidates = matchedRole ? matchedRole.picks : [
    'kael','lyra','nyx','zane','brynhild','noctis','ryo','mama-elda','dorin','vera',
    'elia','captain-drake','mira','kai','yuki','kenji','nova','alex','mia','orin'
  ];
  const identity = String(npc?.id || npc?.name || 'npc');
  let stableHash = 2166136261;
  for (const character of identity) stableHash = Math.imul(stableHash ^ character.charCodeAt(0), 16777619) >>> 0;
  const fallbackPortrait = getAtrV2Asset('npcs', candidates[stableHash % candidates.length]);
  if (fallbackPortrait) return fallbackPortrait;
  return null;
}


function getBossPortrait(name) {
  return getAtrV2Asset('bosses', name);
}

module.exports = {
  prepareAetherysVisualPack,
  getPageAsset,
  getNpcPortrait,
  getAtrV2Asset,
  getBossPortrait,
  getManifest
};
