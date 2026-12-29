const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const W = 1280, H = 720;

function esc(v='') {
  return String(v).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
}

function bar(value, max, width=330) {
  const ratio = Math.max(0, Math.min(1, Number(value || 0) / Math.max(1, Number(max || 1))));
  return { width, fill: Math.round(width * ratio), pct: Math.round(ratio * 100) };
}

async function render(svg) {
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

function shell(title, subtitle, body) {
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#111827"/><stop offset="0.55" stop-color="#05070c"/><stop offset="1" stop-color="#162032"/></linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#33c7ff"/><stop offset="1" stop-color="#9b5cff"/></linearGradient>
    <filter id="shadow"><feDropShadow dx="0" dy="12" stdDeviation="12" flood-opacity=".45"/></filter>
  </defs>
  <rect width="100%" height="100%" fill="url(#bg)"/>
  <rect x="0" y="0" width="12" height="720" fill="url(#accent)"/>
  <rect x="52" y="42" width="1176" height="92" rx="12" fill="#0a0f18" stroke="#2b425d" stroke-width="2"/>
  <text x="84" y="82" fill="#dff7ff" font-size="34" font-family="Arial" font-weight="700">${esc(title)}</text>
  <text x="84" y="113" fill="#7f9ab3" font-size="18" font-family="Arial">${esc(subtitle)}</text>
  <text x="1170" y="88" text-anchor="end" fill="#33c7ff" font-size="20" font-family="Arial" font-weight="700">ATR ONLINE</text>
  <circle cx="1198" cy="108" r="7" fill="#55e88b"/>
  ${body}
  <text x="84" y="686" fill="#5d7086" font-size="16" font-family="Arial">AFTER THE REBIRTH • INTERFACE TACTIQUE</text>
  </svg>`;
}

async function generateRegistrationPanel(step, data={}) {
  const steps = ['IDENTITÉ','PROFIL','ÂGE','ORIGINE','RACE','AFFINITÉ','APPARENCE','ÉVEIL'];
  const current = Math.max(0, Math.min(7, Number(step)||0));
  const prompts = [
    ['TON NOM. TON HISTOIRE.','Entre le nom qui sera inscrit dans les chroniques.'],
    ['QUI DEVIENDRAS-TU ?','Définis l’identité de ton héritier.'],
    ['LE TEMPS FAÇONNE LES DESTINS','Choisis l’âge de ton personnage.'],
    ['D’OÙ VIENS-TU ?','Un royaume, une cité ou une terre oubliée.'],
    ['LE SANG DES ANCIENS','Choisis la race qui marquera ton existence.'],
    ['LA PREMIÈRE RÉSONANCE','Quelle force répond à ton âme ?'],
    ['L’APPARENCE DE TON DESTIN','Décris ton visage, tes cheveux, ta tenue et ton aura.'],
    ['LA MATRICE T’A RECONNU','Ton personnage entre désormais dans Aetheris.']
  ];
  const [headline,desc] = prompts[current];
  const headlineSize = headline.length > 24 ? 25 : headline.length > 18 ? 29 : 34;
  // Une illustration distincte par étape pour faire voyager le joueur dans Aetheris.
  // Fonds locaux vérifiés dans le dépôt : toujours disponibles hors ligne.
  const backgrounds = [
    'assets/atr_v2/atr_v2_world_villes-neon.webp',
    'assets/atr_v2/atr_v2_world_aetheris-cover.webp',
    'assets/atr_v2/atr_v2_world_temples-divins.webp',
    'assets/atr_v2/atr_v2_world_ports-mers.webp',
    'assets/atr_v2/atr_v2_world_creatures-aetheris.webp',
    'assets/atr_v2/atr_v2_world_donjons-cristal.webp',
    'assets/atr_v2/atr_v2_world_old-npc-portraits.webp',
    'assets/atr_v2/atr_v2_world_champs-ruines.webp'
  ];
  // Photographies réelles réutilisées depuis Wikimedia Commons.
  // Si le réseau est indisponible, le fond local correspondant prend le relais.
  const remoteBackgrounds = {
    0: 'https://upload.wikimedia.org/wikipedia/commons/f/f7/Grimaud-village-09.jpg',
    3: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1a/View_of_the_Castle_through_a_forest%2C_Prague_-_9482.jpg/1280px-View_of_the_Castle_through_a_forest%2C_Prague_-_9482.jpg',
    6: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/31/Medieval_garden_of_Sainte-Agnes.jpg/1280px-Medieval_garden_of_Sainte-Agnes.jpg',
    7: 'https://upload.wikimedia.org/wikipedia/commons/a/ac/Winter_View_of_the_Courtyard_of_a_Medieval_Castle_in_Ruins_%28IA_mma_winter_view_of_the_courtyard_of_a_medieval_castle_in_ruins_383414%29.jpg'
  };
  const stageMottos = [
    'LES CHRONIQUES ATTENDENT TON NOM',
    'TON IDENTITÉ PREND FORME',
    'LE TEMPS TRACE TON PREMIER SILLON',
    'CHAQUE ORIGINE A SON HISTOIRE',
    'LE SANG PORTE UN HÉRITAGE',
    'UNE FORCE S’ÉVEILLE EN TOI',
    'TON APPARENCE, TA SIGNATURE',
    'LE MONDE OUVRE SES PORTES'
  ];
  const backgroundPath = path.join(__dirname, backgrounds[current]);
  const progress = Math.round(((current+1)/8)*100);
  const stepsSvg = steps.map((s,i)=>{
    const x=86+i*137, active=i===current, done=i<current;
    return '<g><circle cx="'+(x+14)+'" cy="615" r="13" fill="'+(active?'#e8c98a':done?'#83c9aa':'#273343')+'" stroke="'+(active?'#fff0c8':'#66758a')+'" stroke-width="1.5"/><text x="'+(x+14)+'" y="620" text-anchor="middle" fill="#111820" font-size="12" font-family="Arial" font-weight="700">'+(i+1)+'</text><text x="'+(x+34)+'" y="620" fill="'+(active?'#fff0c8':done?'#b9e5d0':'#a7b2c1')+'" font-size="12" font-family="Arial" font-weight="700">'+s+'</text></g>';
  }).join('');
  const overlay = Buffer.from(
    '<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" xmlns="http://www.w3.org/2000/svg">'+
    '<defs><linearGradient id="shade" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#080d16" stop-opacity=".08"/><stop offset=".42" stop-color="#080d16" stop-opacity=".60"/><stop offset=".68" stop-color="#070b13" stop-opacity=".96"/><stop offset="1" stop-color="#070b13" stop-opacity=".98"/></linearGradient>'+
    '<linearGradient id="goldline" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#8b6b3e"/><stop offset=".5" stop-color="#f0d8a2"/><stop offset="1" stop-color="#8b6b3e"/></linearGradient><radialGradient id="sigil"><stop stop-color="#e8c98a" stop-opacity=".22"/><stop offset="1" stop-color="#e8c98a" stop-opacity="0"/></radialGradient></defs>'+
    '<rect width="1280" height="720" fill="#080d16"/><rect width="1280" height="720" fill="url(#shade)"/>'+
    '<rect x="34" y="30" width="1212" height="660" rx="18" fill="none" stroke="#d6bd8b" stroke-opacity=".50" stroke-width="1.5"/><path d="M34 92 H1246" stroke="url(#goldline)" stroke-opacity=".65"/>'+
    '<text x="78" y="67" fill="#f1dfb7" font-size="18" font-family="Georgia,serif" letter-spacing="5">AFTER THE REBIRTH</text><text x="1200" y="67" text-anchor="end" fill="#a9b4c3" font-size="13" font-family="Arial" letter-spacing="3">MATRICE D’INCARNATION</text>'+
    '<circle cx="350" cy="355" r="260" fill="url(#sigil)"/><circle cx="350" cy="355" r="226" fill="none" stroke="#e7c98d" stroke-opacity=".14" stroke-width="1"/><circle cx="350" cy="355" r="206" fill="none" stroke="#e7c98d" stroke-opacity=".36" stroke-width="1.5"/><circle cx="350" cy="355" r="184" fill="none" stroke="#e7c98d" stroke-opacity=".22" stroke-dasharray="3 10"/><circle cx="350" cy="355" r="150" fill="none" stroke="#f0d8a2" stroke-opacity=".12" stroke-dasharray="1 8"/>',
    '<path d="M350 105 V165 M350 545 V605 M100 355 H160 M540 355 H600 M173 178 L215 220 M485 490 L527 532 M173 532 L215 490 M485 220 L527 178" stroke="#f0d8a2" stroke-opacity=".66" stroke-width="2"/><path d="M350 205 L368 337 L500 355 L368 373 L350 505 L332 373 L200 355 L332 337 Z" fill="none" stroke="#e8c98a" stroke-opacity=".16" stroke-width="1.5"/><circle cx="350" cy="355" r="8" fill="#e8c98a" fill-opacity=".55"/>',
    '<text x="350" y="590" text-anchor="middle" fill="#f0d8a2" fill-opacity=".88" font-size="13" font-family="Arial" letter-spacing="3">'+esc(stageMottos[current])+'</text>',
    '<rect x="690" y="126" width="510" height="432" rx="16" fill="#070b13" fill-opacity=".76" stroke="#c9ad76" stroke-opacity=".54"/>'+
    '<text x="738" y="177" fill="#d7bb83" font-size="14" font-family="Arial" letter-spacing="4">ÉTAPE '+(current+1)+' / 8</text>'+
    '<text x="738" y="245" fill="#fff7e8" font-size="'+headlineSize+'" font-family="Georgia,serif" font-weight="700">'+esc(headline)+'</text><path d="M738 270 H1148" stroke="url(#goldline)" stroke-width="2"/>'+
    '<text x="738" y="316" fill="#c2cbd5" font-size="19" font-family="Arial">'+esc(desc)+'</text>'+
    '<text x="738" y="390" fill="#8493a5" font-size="13" font-family="Arial" letter-spacing="3">HÉRITIER</text><text x="738" y="428" fill="#f4e7ca" font-size="27" font-family="Georgia,serif">'+esc(data.name || 'NOM NON DÉFINI')+'</text>'+
    '<rect x="738" y="470" width="410" height="5" rx="2.5" fill="#29313d"/><rect x="738" y="470" width="'+Math.round(410*progress/100)+'" height="5" rx="2.5" fill="url(#goldline)"/>'+
    '<text x="1148" y="501" text-anchor="end" fill="#b9a47e" font-size="13" font-family="Arial">'+progress+'% DE L’INCARNATION</text>'+
    stepsSvg+'<text x="78" y="665" fill="#a9b4c3" font-size="12" font-family="Arial" letter-spacing="2">AETHERIS • LES CHRONIQUES DU MONDE BRISÉ</text><text x="1200" y="665" text-anchor="end" fill="#d8c08e" font-size="12" font-family="Arial" letter-spacing="2">UN MONDE. MILLE DESTINS.</text></svg>'
  );
  const remoteUrl = remoteBackgrounds[current];
  if (remoteUrl) {
    try {
      const response = await fetch(remoteUrl, { signal: AbortSignal.timeout(7000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const imageBuffer = Buffer.from(await response.arrayBuffer());
      if (imageBuffer.length > 12 * 1024 * 1024) throw new Error('Image trop volumineuse');
      return sharp(imageBuffer).rotate().resize(W,H,{fit:'cover',position:'centre'}).modulate({brightness:0.68,saturation:0.82}).composite([{input:overlay}]).jpeg({quality:90,mozjpeg:true}).toBuffer();
    } catch (error) {
      console.warn('[ATR-VISUAL] Image distante indisponible, utilisation du fond local:', error.message);
    }
  }
  if (fs.existsSync(backgroundPath)) {
    return sharp(backgroundPath).resize(W,H,{fit:'cover',position:'centre'}).modulate({brightness:0.76,saturation:0.88}).composite([{input:overlay}]).jpeg({quality:92,mozjpeg:true}).toBuffer();
  }
  return sharp(overlay).jpeg({quality:92,mozjpeg:true}).toBuffer();
}
async function generateTacticalStatus(player, equipped={}) {
  const hp=bar(player.health,player.maxHealth), mp=bar(player.mana,player.maxMana);
  const row=(label,b,y,color)=>`<text x="110" y="${y}" fill="#d7e5f0" font-size="20" font-family="Arial" font-weight="700">${label}</text><rect x="300" y="${y-20}" width="${b.width}" height="16" rx="8" fill="#182635"/><rect x="300" y="${y-20}" width="${b.fill}" height="16" rx="8" fill="${color}"/><text x="650" y="${y}" fill="#d7e5f0" font-size="18" font-family="Arial">${b.pct}%</text>`;
  const body=`
  <rect x="78" y="165" width="720" height="470" rx="16" fill="#09131f" stroke="#263f57"/>
  <text x="110" y="220" fill="#fff" font-size="30" font-family="Arial" font-weight="700">${esc(player.name || 'HÉRITIER')}</text>
  <text x="110" y="255" fill="#8199ad" font-size="18" font-family="Arial">NIVEAU ${player.level || 1} • RANG ${esc(player.rank || 'F')}</text>
  ${row('VIE',hp,325,'#ff4d67')}
  ${row('MANA',mp,380,'#4ba8ff')}
  <text x="110" y="450" fill="#9db2c4" font-size="19" font-family="Arial">💰 COL</text><text x="650" y="450" fill="#fff" font-size="25" font-family="Arial" text-anchor="end">${player.col || 0}</text>
  <text x="110" y="500" fill="#9db2c4" font-size="19" font-family="Arial">📍 POSITION</text><text x="650" y="500" fill="#fff" font-size="19" font-family="Arial" text-anchor="end">${esc(player.location || 'Inconnue')}</text>
  <text x="110" y="550" fill="#9db2c4" font-size="19" font-family="Arial">👗 TENUE</text><text x="650" y="550" fill="#fff" font-size="18" font-family="Arial" text-anchor="end">${esc(player.equippedOutfit || 'Tenue de base')}</text>
  <rect x="835" y="165" width="360" height="470" rx="16" fill="#0a111b" stroke="#263f57"/>
  <text x="875" y="220" fill="#33c7ff" font-size="22" font-family="Arial" font-weight="700">ÉQUIPEMENT</text>
  ${['head','chest','arms','legs','weapon'].map((s,i)=>`<text x="875" y="${280+i*58}" fill="${equipped[s]?'#7df7ad':'#718096'}" font-size="22" font-family="Arial">${equipped[s]?'●':'○'} ${s.toUpperCase()}</text>`).join('')}
  `;
  return render(shell('STATUT TACTIQUE', 'LECTURE EN TEMPS RÉEL DE LA MATRICE', body));
}

async function generateMenuPanel(player) {
  // Static HD menu fallback used only when the committed MP4 animation is unavailable.
  const backgroundCandidates = [
    path.join(__dirname, 'assets', 'locations', 'eldoria.jpg'),
    path.join(__dirname, 'assets', 'real_fantasy_world_map_bg.jpg'),
    path.join(__dirname, 'assets', 'locations', 'academy.jpg')
  ];
  const backgroundPath = backgroundCandidates.find(p => fs.existsSync(p));
  const name = esc(player?.name || 'VOYAGEUR');
  const cards = [
    ['01', 'AVENTURE', '/action  •  /quests'],
    ['02', 'PERSONNAGE', '/profil  •  /statut'],
    ['03', 'EXPLORATION', '/map  •  /lieux'],
    ['04', 'ÉQUIPEMENT', '/tenue  •  /boutique'],
    ['05', 'CHRONIQUES', '/lore  •  /bestiaire'],
    ['06', 'SYSTÈME', '/status  •  /help']
  ];
  const cardSvg = cards.map((c, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 74 + col * 382, y = 390 + row * 132;
    return `<g>
      <rect x="${x}" y="${y}" width="350" height="108" rx="13" fill="#080d18" fill-opacity=".91" stroke="#b18aff" stroke-opacity=".62" stroke-width="1.5"/>
      <text x="${x+22}" y="${y+31}" fill="#bfa0ff" font-size="15" font-family="Arial" font-weight="700" letter-spacing="2">${c[0]}</text>
      <text x="${x+22}" y="${y+61}" fill="#ffffff" font-size="22" font-family="Arial" font-weight="700" letter-spacing="1">${c[1]}</text>
      <text x="${x+22}" y="${y+87}" fill="#c9bde0" font-size="15" font-family="Arial">${c[2]}</text>
    </g>`;
  }).join('');
  const overlay = Buffer.from(`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="veil" x1="0" y1="0" x2="0.9" y2="1"><stop stop-color="#070512" stop-opacity=".70"/><stop offset=".48" stop-color="#090817" stop-opacity=".52"/><stop offset="1" stop-color="#050711" stop-opacity=".92"/></linearGradient>
      <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#8e5bff"/><stop offset=".55" stop-color="#e1c3ff"/><stop offset="1" stop-color="#8e5bff"/></linearGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#veil)"/>
    <rect x="48" y="42" width="1184" height="300" rx="18" fill="#070914" fill-opacity=".58" stroke="#a87cff" stroke-opacity=".52"/>
    <text x="86" y="100" fill="#d4b7ff" font-size="17" font-family="Arial" font-weight="700" letter-spacing="5">GHENO-CITY-2 PRÉSENTE</text>
    <text x="82" y="180" fill="#ffffff" font-size="62" font-family="Georgia,serif" font-weight="700" letter-spacing="3">AFTER THE REBIRTH</text>
    <rect x="86" y="205" width="560" height="3" rx="2" fill="url(#gold)"/>
    <text x="88" y="249" fill="#e7ddf5" font-size="24" font-family="Arial">AETHERIS • LES CHRONIQUES DU MONDE BRISÉ</text>
    <text x="88" y="294" fill="#d1baff" font-size="20" font-family="Arial">Bienvenue, ${name}</text>
    <text x="1190" y="294" text-anchor="end" fill="#d1baff" font-size="16" font-family="Arial" letter-spacing="3">UN MONDE • MILLE DESTINS</text>
    ${cardSvg}
    <text x="80" y="690" fill="#d4c7e9" font-size="14" font-family="Arial" letter-spacing="2">ATR  •  CREATED BY EOZA</text>
  </svg>`);
  if (backgroundPath) {
    return sharp(backgroundPath)
      .resize(W, H, { fit: 'cover', position: 'centre' })
      .modulate({ brightness: 0.78, saturation: 0.82 })
      .composite([{ input: overlay }])
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
  }
  return sharp(overlay).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

async function generateArchivePanel() {
  const entries=[
    ['ORIGINES','One Above All • Idée du Mal'],
    ['INTERSTICE','Béhérits • Apôtres • Causalité'],
    ['ROYAUMES','Elion • Valkyr • Nécropolis'],
    ['ACADÉMIE','Écoles • Clubs • Techniques'],
    ['CHRONIQUES','Convergence • Guerres • Histoire'],
    ['PERSONNAGES','PNJ importants et légendes']
  ];
  const body=entries.map((e,i)=>{
    const x=i%2?650:85, y=175+Math.floor(i/2)*150;
    return `<rect x="${x}" y="${y}" width="545" height="118" rx="14" fill="#0a1420" stroke="#2c445d"/><text x="${x+30}" y="${y+45}" fill="#dff7ff" font-size="25" font-family="Arial" font-weight="700">${e[0]}</text><text x="${x+30}" y="${y+82}" fill="#8ea7bb" font-size="17" font-family="Arial">${e[1]}</text>`;
  }).join('');
  return render(shell('ARCHIVES D’AETHERYS','BASE DE DONNÉES HISTORIQUE • /lore <sujet>',body));
}

module.exports={generateRegistrationPanel,generateTacticalStatus,generateMenuPanel,generateArchivePanel};
