const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { getSubjectCutout } = require('./character-cutout');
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
  { asset: 'ports-mers', terms: ['ports et mers', 'port des brumes', 'ports mers', 'archipel des murmures', 'port brume', 'quai des brumes'] },
  { asset: 'marche-noir', terms: ['marche noir', 'syndicat du marche noir'] },
  { asset: 'iles-flottantes', terms: ['iles flottantes', 'ile flottante'] },
  { asset: 'champs-ruines', terms: ['champs de bataille', 'champs ruines', 'ruines', 'bastion d orkh', 'fort sang', 'fort-sang'] },
  { asset: 'donjons-cristal', terms: ['donjons de cristal', 'donjon de cristal', 'labyrinthe'] },
  { asset: 'villes-neon', terms: ['villes neon', 'gheno city 2', 'gheno city', 'gheno souterrain', 'gheno'] },
  { asset: 'temples-divins', terms: ['temples divins', 'temple du one above all', 'sanctuaire'] },
  { asset: 'forets-mystiques', terms: ['forets mystiques', 'foret de l eveil', 'sylva lumia', 'college elfique'] },
  { asset: 'creatures-aetheris', terms: ['creatures d aetheris', 'bestiaire', 'bestiary', 'terres bestiales', 'oakhaven', 'cercle des totems'] }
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
  // Prefer the exact place from the user's visual atlas; keep the existing
  // AETHERYS pack as a safe fallback until every atlas image is committed.
  let background = null;
  try {
    const { findAtlasEntry, getAtlasImage } = require('./atr-atlas');
    const atlasEntry = findAtlasEntry(player.subLocation) ||
      findAtlasEntry(player.zone) || findAtlasEntry(player.location);
    if (atlasEntry) {
      const atlasAsset = getAtlasImage(atlasEntry.kingdom, atlasEntry.name);
      if (atlasAsset && atlasAsset.file) {
        background = { key: 'atr-atlas:' + atlasEntry.page, file: atlasAsset.file };
      }
    }
  } catch (error) {
    console.warn('[WORLD VISUAL] Atlas ATR indisponible, fallback AETHERYS:', error.message);
  }
  if (!background) background = findBackground(player);

  // These are all NPCs physically stored in the player's exact room, not
  // merely the NPCs mentioned by the current action or selected for dialogue.
  const presentNpcs = (Array.isArray(npcs) ? npcs : [])
    .filter(n => n && n.name)
    .slice(0, 5);
  const portraitSlug = /^[a-z0-9-]{1,90}$/i.test(String(player.characterPortrait || ''))
    ? String(player.characterPortrait) : '';
  const playerPortraitFile = portraitSlug
    ? path.join(__dirname, 'assets', 'atr_v2', 'atr_v2_npcs_' + portraitSlug + '.webp')
    : null;
  const hasPlayerPortrait = Boolean(playerPortraitFile && fs.existsSync(playerPortraitFile));
  if (!background && !hasPlayerPortrait && !presentNpcs.some(n => n.imageUrl || getNpcPortrait(n))) return null;

  const outfitName = player.equippedOutfit || 'Tenue habituelle';
  const visualKey = (background ? background.key : 'no-bg') +
    '|player:' + (hasPlayerPortrait ? portraitSlug : 'no-portrait') +
    '|npcs:' + presentNpcs.map(n => n.id || n.name).join(',') +
    '|outfit:' + outfitName;

  const esc = value => String(value || '').replace(/[&<>"]/g, ch =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  try {
    const width = 1280, height = 720;
    let base;
    if (background) {
      const raw = await fs.promises.readFile(background.file);
      base = await sharp(raw).rotate().resize(width, height, { fit: 'cover' }).jpeg({ quality: 90 }).toBuffer();
    } else {
      const fallbackSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#172b3b"/><stop offset="1" stop-color="#080e18"/></linearGradient></defs><rect width="1280" height="720" fill="url(#g)"/></svg>';
      base = Buffer.from(fallbackSvg);
    }

    // Scene header.
    const header = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="104">' +
      '<rect width="1280" height="104" fill="#071019" fill-opacity=".84"/>' +
      '<rect width="8" height="104" fill="#35c8ff"/>' +
      '<text x="32" y="43" fill="#f1f8ff" font-family="Arial" font-size="30" font-weight="700">' + esc(player.subLocation || player.zone || player.location) + '</text>' +
      '<text x="34" y="76" fill="#a8c0d2" font-family="Arial" font-size="18">' + esc(player.location || 'Aetheris') + '  •  ' + esc(player.name) + '</text></svg>'
    );

    const composites = [{ input: header, left: 0, top: 0 }];
    const shownNames = [];
    const castCards = [
      ...(hasPlayerPortrait ? [{
        name: player.name || 'Personnage joueur',
        role: 'PERSONNAGE JOUEUR',
        source: playerPortraitFile,
        isPlayer: true
      }] : []),
      ...presentNpcs.map(npc => ({
        id: npc.id,
        name: npc.name,
        role: npc.role || 'Présent sur les lieux',
        source: npc.imageUrl || getNpcPortrait(npc),
        isPlayer: false
      }))
    ];
    const cardWidth = 190, cardHeight = 198, gap = 18;
    const count = Math.min(castCards.length, 6);
    const totalWidth = count * cardWidth + Math.max(0, count - 1) * gap;
    const firstX = Math.max(24, Math.round((width - totalWidth) / 2));

    for (let i = 0; i < count; i++) {
      const castMember = castCards[i];
      const source = castMember.source;
      const x = firstX + i * (cardWidth + gap);
      const top = height - cardHeight - 20;
      let portrait = null;
      if (source) {
        try {
          const raw = await readVisual(source);
          if (raw) {
            const cutoutHint = castMember.isPlayer
              ? 'scene-player:' + portraitSlug
              : 'scene-cast:' + (castMember.id || castMember.name);
            try {
              const cutout = await getSubjectCutout(raw, cutoutHint);
              portrait = await sharp(cutout).rotate()
                .resize(cardWidth - 12, 142, { fit: 'contain', position: 'centre' })
                .png().toBuffer();
            } catch (cutoutError) {
              // The cutout model is optional: a failed/slow download must never
              // turn a real NPC portrait into an empty dark card.
              console.warn('[WORLD VISUAL] Détourage indisponible pour ' + castMember.name + ', portrait original conservé:', cutoutError.message);
              portrait = await sharp(raw).rotate()
                .resize(cardWidth - 12, 142, {
                  fit: 'contain',
                  position: 'centre',
                  background: { r: 23, g: 38, b: 56, alpha: 1 }
                })
                .png().toBuffer();
            }
          }
        } catch (portraitError) {
          console.warn('[WORLD VISUAL] Portrait ignoré (' + castMember.name + '):', portraitError.message);
        }
      }

      const borderColor = castMember.isPlayer ? '#61e8d5' : '#6b9bb5';
      const cardSvg = Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' + cardWidth + '" height="' + cardHeight + '">' +
        '<defs><linearGradient id="cardEdge" x1="0" y1="0" x2="1" y2="1"><stop stop-color="' + borderColor + '"/><stop offset="1" stop-color="' + (castMember.isPlayer ? '#a77cff' : '#6b9bb5') + '"/></linearGradient></defs>' +
        '<rect x="1" y="1" width="' + (cardWidth-2) + '" height="' + (cardHeight-2) + '" rx="15" fill="#071019" fill-opacity=".96" stroke="url(#cardEdge)" stroke-width="' + (castMember.isPlayer ? '3' : '2') + '"/>' +
        '<rect x="7" y="7" width="' + (cardWidth-14) + '" height="142" rx="10" fill="#172638"/>' +
        '<rect x="7" y="154" width="' + (cardWidth-14) + '" height="37" rx="7" fill="#10202d"/>' +
        '<text x="16" y="178" fill="#f3f8ff" font-family="Arial" font-size="15" font-weight="700">' + esc(castMember.name).slice(0, 22) + '</text>' +
        '<text x="16" y="208" fill="' + (castMember.isPlayer ? '#61e8d5' : '#8fc8e4') + '" font-family="Arial" font-size="12">' + esc(castMember.role).slice(0, 28) + '</text>' +
        '</svg>'
      );
      composites.push({ input: cardSvg, left: x, top });
      if (portrait) composites.push({ input: portrait, left: x + 7, top: top + 7 });
      if (!castMember.isPlayer) shownNames.push(castMember.name);
    }

    const result = await sharp(base).composite(composites).jpeg({ quality: 88 }).toBuffer();
    const extraCount = Math.max(0, presentNpcs.length - shownNames.length);
    return {
      buffer: result,
      key: visualKey,
      caption: '📍 *' + (player.location || 'Aetheris') + ' — ' + (player.subLocation || player.zone || 'Lieu inconnu') + '*\n' +
        (shownNames.length ? '👥 *PNJ présents :* ' + shownNames.join(', ') + (extraCount ? ' et ' + extraCount + ' autre(s)' : '') + '\n' : '👥 *Aucun PNJ enregistré dans cette scène.*\n') +
        '👗 *Tenue :* ' + outfitName
    };
  } catch (error) {
    console.error('[WORLD VISUAL] Impossible de construire le visuel:', error.message);
    return null;
  }
}

module.exports = { SCENE_PAGES, findBackground, buildSceneVisual, sceneHudSvg };
