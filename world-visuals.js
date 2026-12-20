const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { getPageAsset, getNpcPortrait, getAtrV2Asset } = require('./aetherys-visual-pack');

/**
 * Décors officiels du pack AETHERYS.
 * Les numéros renvoient aux pages illustrées du PDF source.
 * Aucun décor générique n'est substitué à une illustration officielle.
 */
const SCENE_PAGES = [
  // Empire Impérial d'Elion — page officielle AETHERYS 47
  { page: 47, terms: [
    'eldoria', 'empire imperial d elion', 'elion', 'solis', 'riverbend',
    'green fields', 'portes d elion', 'academie imperiale', 'academie de la lame d argent',
    'lame d argent', 'quartier imperial', 'palais imperial'
  ] },
  // Royaume de Valkyrr — page officielle AETHERYS 48
  { page: 48, terms: [
    'valkyrr', 'gearhead', 'sparkwell', 'grand laboratoire', 'marche de l ether',
    'lycee de l ether', 'lycee superieur de l ether', 'quartier des sciences',
    'poste de controle', 'port de valkyrr'
  ] },
  // Gheno souterrain — page officielle AETHERYS 50
  { page: 50, terms: [
    'gheno', 'gheno souterrain', 'marche noir', 'caveau des ombres',
    'taverne de l exile', 'ecole des ombres', 'ecole de l ombre silencieuse',
    'bas fonds', 'ombre silencieuse'
  ] },
  // Forêt de l'Éveil — page officielle AETHERYS 49
  { page: 49, terms: [
    'sylva', 'foret de l eveil', 'sylva lumia', 'arbre mere',
    'sources d argent', 'clairiere du destin', 'racines eternelles',
    'college elfique', 'college elfique de sylva lumia'
  ] },
  // Dominion Noir / Nécropolis — page officielle AETHERYS 46
  { page: 46, terms: [
    'necropolis', 'necropole', 'vharos', 'dominion noir', 'dominion noir de vharos',
    'marais putrides', 'donjon de la liche', 'champs eternels', 'fort desolation',
    'sepulture de sang', 'trone du jugement', 'allee des tombeaux', 'val des pleurs',
    'necropole d ebene', 'le seuil'
  ] },
  // Interstice — page officielle AETHERYS 51
  { page: 51, terms: [
    'interstice', 'ravin des ames', 'foret des beh erits', 'foret des beherits',
    'tour de la main', 'miroir deform', 'fissure du neant'
  ] },
  // Abysse inférieur — page officielle AETHERYS 44
  { page: 44, terms: [
    'abysse inferieur', 'pandemonium', 'cite de pandemonium', 'lac de soufre',
    'trone de flammes', 'bastion du peche', 'fosse de sang'
  ] }
];

function normalize(value = '') {
  return String(value)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Each illustration is associated with its real subject. Avoid generic
// keywords (e.g. "ville", "port", "forêt") that can match unrelated locations.
const V2_SCENE_ASSETS = [
  { asset: 'empire-elion', terms: ['empire imperial d elion', 'empire d elion', 'eldoria', 'elion'] },
  { asset: 'empire-elion', terms: ['academie imperiale', 'academie de la lame d argent', 'lame d argent', 'palais imperial'] },
  { asset: 'valkyrr', terms: ['royaume de valkyrr', 'valkyrr', 'gearhead', 'sparkwell', 'grand laboratoire', 'marche de l ether', 'quartier des sciences'] },
  { asset: 'dominion-noir', terms: ['dominion noir de vharos', 'dominion noir', 'vharos', 'necropolis', 'marais putrides', 'donjon de la liche', 'fort desolation', 'sepulture de sang'] },
  { asset: 'lycee-ether', terms: ['lycee de l ether', 'lycee superieur de l ether'] },
  { asset: 'ecole-ombres', terms: ['ecole des ombres', 'ecole de l ombre silencieuse'] },
  { asset: 'ports-mers', terms: ['ports et mers', 'port des brumes', 'ports mers'] },
  { asset: 'marche-noir', terms: ['marche noir', 'syndicat du marche noir'] },
  { asset: 'iles-flottantes', terms: ['iles flottantes', 'ile flottante'] },
  { asset: 'champs-ruines', terms: ['champs de bataille', 'champs ruines', 'ruines'] },
  { asset: 'donjons-cristal', terms: ['donjons de cristal', 'donjon de cristal', 'labyrinthe'] },
  { asset: 'villes-neon', terms: ['villes neon', 'gheno city 2', 'gheno city'] },
  { asset: 'temples-divins', terms: ['temples divins', 'temple du one above all', 'sanctuaire'] },
  { asset: 'forets-mystiques', terms: ['forets mystiques', 'foret de l eveil', 'sylva lumia', 'college elfique'] },
  { asset: 'creatures-aetheris', terms: ['creatures d aetheris', 'bestiaire', 'bestiary'] }
];

function findBackground(player = {}) {
  const location = normalize(player.location);
  const zone = normalize(player.zone);
  const subLocation = normalize(player.subLocation);
  // Resolve the main location first. A zone/sub-location must never
  // accidentally replace the kingdom backdrop because of a loose keyword.
  const v2Scene = [subLocation, zone, location]
    .map(field => V2_SCENE_ASSETS.find(entry =>
      entry.terms.some(term => field && (field === normalize(term) || field.includes(normalize(term))))
    ))
    .find(Boolean);
  if (v2Scene) {
    const file = getAtrV2Asset('world', v2Scene.asset);
    if (file) return { key: 'atr-v2:' + v2Scene.asset, file };
  }

  const context = [subLocation, zone, location].filter(Boolean).join(' ');
  const official = SCENE_PAGES.find(entry =>
    entry.terms.some(term => context.includes(normalize(term)))
  );
  if (official) {
    const file = getPageAsset(official.page);
    if (file) return { key: 'pdf-page:' + official.page, file };
  }

  return null;
}

async function readVisual(source) {
  if (!source) return null;
  if (/^https?:\/\//i.test(source)) {
    const axios = require('axios');
    const response = await axios.get(source, { responseType: 'arraybuffer', timeout: 12000 });
    return Buffer.from(response.data);
  }
  const file = path.isAbsolute(source) ? source : path.join(__dirname, source);
  if (!fs.existsSync(file)) return null;
  return fs.promises.readFile(file);
}

function chooseFeaturedNpc(npcs = []) {
  return npcs.find(n => n.imageUrl) ||
    npcs.find(n => getNpcPortrait(n)) ||
    null;
}

function sceneHudSvg(width, height, player, npc) {
  const esc = v => String(v || '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  const location = esc(player.location || 'Aetherys');
  const sub = esc(player.subLocation || 'Zone inconnue');
  const npcLine = npc ? 'PNJ : ' + esc(npc.name) : 'ZONE ACTIVE';
  const svg = '<svg width="' + width + '" height="' + height + '" xmlns="http://www.w3.org/2000/svg">' +
    '<rect x="0" y="' + (height-145) + '" width="' + Math.min(width,620) + '" height="145" fill="#071019" fill-opacity="0.88"/>' +
    '<rect x="0" y="' + (height-145) + '" width="10" height="145" fill="#33c7ff"/>' +
    '<text x="34" y="' + (height-102) + '" fill="#dff7ff" font-family="Arial" font-size="30" font-weight="700">' + location + '</text>' +
    '<text x="34" y="' + (height-66) + '" fill="#8ca7bb" font-family="Arial" font-size="19">' + sub + '</text>' +
    '<text x="34" y="' + (height-28) + '" fill="#ffffff" font-family="Arial" font-size="17">' + npcLine + ' • STYLE : ' + esc(player.equippedOutfit || 'Base') + '</text></svg>';
  return Buffer.from(svg);
}

async function buildSceneVisual({ player, npcs = [] }) {
  const background = findBackground(player);
  const visibleNpcs = (Array.isArray(npcs) ? npcs : []).filter(n => n && (n.imageUrl || getNpcPortrait(n)));
  if (!background && !visibleNpcs.length) return null;

  const outfitName = player.equippedOutfit || 'base-outfit';
  const npcKey = visibleNpcs.map(n => n.id || n.name).join(',');
  const visualKey = (background ? background.key : 'no-bg') + '|npcs:' + npcKey + '|outfit:' + outfitName;

  try {
    const backgroundBuffer = background ? await fs.promises.readFile(background.file) : null;
    const layers = [];
    const labels = [];

    // Only use assets with a real alpha channel as character cut-outs.
    // Opaque portraits are deliberately not pasted as rectangles over the scene.
    for (const npc of visibleNpcs.slice(0, 6)) {
      const sources = [npc.imageUrl, getNpcPortrait(npc), getAtrV2Asset('npcs', normalize(npc.name).replace(/ /g, '-'))].filter(Boolean);
      let sprite = null;
      for (const source of [...new Set(sources)]) {
        try {
          const raw = await readVisual(source);
          if (!raw) continue;
          const meta = await sharp(raw).metadata();
          if (!meta.hasAlpha) continue;
          sprite = await sharp(raw).resize({
            width: Math.round((backgroundBuffer ? 1280 : 900) * 0.24),
            height: Math.round((backgroundBuffer ? 720 : 900) * 0.62),
            fit: 'contain',
            withoutEnlargement: true
          }).png().toBuffer();
          break;
        } catch (assetError) {
          console.warn('[WORLD VISUAL] Sprite ignoré:', assetError.message);
        }
      }
      if (sprite) {
        const width = backgroundBuffer ? 1280 : 900;
        const height = backgroundBuffer ? 720 : 900;
        const count = Math.max(1, Math.min(6, visibleNpcs.length));
        const slot = layers.length;
        const x = Math.round((width / (count + 1)) * (slot + 1) - width * 0.12);
        layers.push({ input: sprite, left: Math.max(0, Math.min(width - 1, x)), top: Math.max(0, height - Math.round(height * 0.64)) });
        labels.push(npc.name);
      }
    }

    if (backgroundBuffer) {
      const width = 1280, height = 720;
      const overlays = [
        ...layers,
        { input: sceneHudSvg(width, height, player, labels.length ? { name: labels.join(', ') } : null), top: 0, left: 0 }
      ];
      return {
        buffer: await sharp(backgroundBuffer).resize(width, height, { fit: 'cover' }).composite(overlays).jpeg({ quality: 90 }).toBuffer(),
        key: visualKey,
        caption: '📍 *' + player.location + ' — ' + player.subLocation + '*\n' +
          (labels.length ? '👥 *Présences :* ' + labels.join(', ') + '\n' : '') +
          '👗 *Style de ' + player.name + ' :* ' + outfitName
      };
    }

    if (layers.length) {
      const width = 900, height = 900;
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="#101827"/></svg>';
      return {
        buffer: await sharp(Buffer.from(svg)).composite(layers).png().toBuffer(),
        key: visualKey,
        caption: '👥 *Présences :* ' + labels.join(', ')
      };
    }
  } catch (error) {
    console.error('[WORLD VISUAL] Impossible de construire le visuel:', error.message);
  }
  return null;
}

module.exports = { SCENE_PAGES, findBackground, buildSceneVisual, sceneHudSvg };
