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
  const steps = ['IDENTITÉ','PROFIL','ÂGE','ORIGINE','RACE','AFFINITÉ','APPARENCE','VALIDATION'];
  const current = Math.max(0, Math.min(7, Number(step)||0));
  let stepSvg = steps.map((s,i)=>{
    const x=90+(i%4)*290, y=168+Math.floor(i/4)*62, active=i===current, done=i<current;
    return `<rect x="${x}" y="${y}" width="250" height="46" rx="8" fill="${active?'#12344b':done?'#153326':'#0b111a'}" stroke="${active?'#33c7ff':done?'#55e88b':'#243447'}"/><text x="${x+125}" y="${y+30}" text-anchor="middle" fill="${active?'#dff7ff':done?'#9ff5bf':'#64748b'}" font-size="16" font-family="Arial" font-weight="700">${i+1}. ${s}</text>`;
  }).join('');

  const prompts=[
    ['CHOISIS TON NOM','Entre un nom de 3 à 20 caractères.'],
    ['IDENTITÉ DU PERSONNAGE','Indique le genre/identité que tu souhaites pour ton personnage.'],
    ['ÂGE DU PERSONNAGE','Entre un âge entre 13 et 120.'],
    ['TON ORIGINE','Choisis un royaume, une cité ou une région.'],
    ['TA RACE','Humain • Elfe • Nain • Homme-bête • Démon • Esprit • Dragon'],
    ['AFFINITÉ INITIALE','Feu • Eau • Vent • Terre • Foudre • Lumière • Ombre • Nature • Éther'],
    ['APPARENCE & STYLE','Décris cheveux, yeux, vêtements, signes distinctifs et aura.'],
    ['PERSONNAGE CRÉÉ','Ton identité est enregistrée dans la Matrice.']
  ];
  const [headline,desc]=prompts[current];
  const body=`
  ${stepSvg}
  <rect x="90" y="260" width="1100" height="300" rx="16" fill="#08111d" stroke="#263a50" filter="url(#shadow)"/>
  <text x="140" y="332" fill="#33c7ff" font-size="22" font-family="Arial" font-weight="700">CRÉATION DU PERSONNAGE</text>
  <text x="140" y="395" fill="#ffffff" font-size="40" font-family="Arial" font-weight="700">${esc(headline)}</text>
  <text x="140" y="438" fill="#a9bac9" font-size="23" font-family="Arial">${esc(desc)}</text>
  <rect x="140" y="480" width="900" height="2" fill="#20354a"/>
  <text x="140" y="525" fill="#7f9ab3" font-size="19" font-family="Arial">HÉRITIER : ${esc(data.name || 'NON DÉFINI')}</text>
  `;
  return render(shell('AFTER THE REBIRTH', 'MATRICE D’INCARNATION • ÉTAPE '+(current+1)+'/8', body));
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
