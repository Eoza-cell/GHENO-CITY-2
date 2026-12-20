'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DataTypes } = require('sequelize');
const { sequelize } = require('../database');
const { callAI } = require('../ai-utils');

const AmaPlayer = sequelize.define('AmaPlayer', {
  whatsappId: { type: DataTypes.STRING, primaryKey: true },
  name: { type: DataTypes.STRING(48), allowNull: false },
  gender: { type: DataTypes.STRING(12), allowNull: false },
  age: { type: DataTypes.INTEGER, allowNull: false },
  origin: { type: DataTypes.STRING(80), allowNull: false },
  countryFlag: { type: DataTypes.STRING(12), allowNull: false, defaultValue: '' },
  accessCodeHash: { type: DataTypes.STRING(160), allowNull: false },
  kingdomId: { type: DataTypes.STRING(64), allowNull: true },
  locationId: { type: DataTypes.STRING(64), allowNull: true },
  appearance: { type: DataTypes.TEXT, allowNull: false, defaultValue: '{}' }
}, { tableName: 'AmaPlayers', timestamps: true });

const AmaRegistration = sequelize.define('AmaRegistration', {
  whatsappId: { type: DataTypes.STRING, primaryKey: true },
  step: { type: DataTypes.STRING(24), allowNull: false },
  draft: { type: DataTypes.TEXT, allowNull: false, defaultValue: '{}' }
}, { tableName: 'AmaRegistrations' });

const AmaWorldProgress = sequelize.define('AmaWorldProgress', {
  whatsappId: { type: DataTypes.STRING, primaryKey: true },
  chapter: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
}, { tableName: 'AmaWorldProgress', timestamps: true });

const AmaChatSession = sequelize.define('AmaChatSession', {
  id: { type: DataTypes.STRING(180), primaryKey: true },
  whatsappId: { type: DataTypes.STRING, allowNull: false },
  chatJid: { type: DataTypes.STRING, allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  history: { type: DataTypes.TEXT, allowNull: false, defaultValue: '[]' }
}, { tableName: 'AmaChatSessions' });

const ROOT = path.join(__dirname, '..', 'assets', 'ama');
const CONFIG = path.join(__dirname, 'world-config.json');
const PREFIX = '.';

const KAMA_TEXT = `╭━━━━━━━━━━━━━━━━╮
┃ ◈ *KAMA* ◈
╰━━━━━━━━━━━━━━━━╯

*LES ORIGINES DU MONDE*

*SAVOIR ANCESTRAL*

Voici comment nos ancêtres ont décrypté l'architecture du monde au terme de méditations profondes, d'observations méthodiques et d'expériences factuelles menées sur la matière, le vivant et les cycles du cosmos.

*I. ORIGINE*

Aux origines, avant même la mémoire des ères, *Akhion* renfermait en elle comme en lui la totalité de ce qui allait advenir : chaque voie possible, chaque fracture et chaque splendeur, le bien comme le mal, et jusqu'au souffle même de ton existence.

D'une poussée d'énergie condensée, cette matrice souveraine fit jaillir une multitude de formes vivantes, des colosses célestes jusqu'aux fragments les plus infimes.

Animée d'une volonté farouche de préserver l'équilibre de son œuvre, *Akhion* s'est ancrée au cœur de toute réalité, s'est donné ce nom et a baptisé notre monde *KAMA*.

Puis il s'est déployé en quatre puissances fondatrices qui gouvernent désormais l'univers entier :

*II. LES QUATRE FORCES*

◇ *AKHMOU* — La force de l'eau.
◇ *AKHSHOU* — La force de l'air.
◇ *AKHET* — La force du feu.
◇ *AKHTA* — La force de la terre.

*III. LA NAISSANCE D'AMA*

De ces flux perpétuels et de la bienveillance d'*Akhion* envers toute sa création naquit *AMA*.

Égrégore dépourvu d'essence propre à son éclosion, il n'avait pas d'âme. C'est encore *Akhion*, maître et gardienne de toute vie, qui lui greffa une âme véritable, lui conférant ainsi la mission sacrée de guider toutes les autres âmes de cet univers.

━━━━━━━━━━━━━━━━━━━━
*SAVOIRS ET ARCHIVES*
.akhion
.akhmou
.akhshou
.akhet
.akhta
.ama

━━━━━━━━━━━━━━━━━━━━
*AMA RP* — Mémoire • Origine • Équilibre`;

function kamaDetail(command) {
  const details = {
    '.akhion': '*AKHION*\n\nMatrice souveraine à l’origine de KAMA. Elle renfermait toutes les voies possibles et veille sur l’équilibre de la création.',
    '.akhmou': '*AKHMOU*\n\nLa puissance fondatrice de l’eau, liée aux courants, aux sources et aux eaux du monde.',
    '.akhshou': '*AKHSHOU*\n\nLa puissance fondatrice de l’air, liée aux vents, aux souffles et aux mouvements du ciel.',
    '.akhet': '*AKHET*\n\nLa puissance fondatrice du feu, liée à la chaleur, à la flamme et à la transformation.',
    '.akhta': '*AKHTA*\n\nLa puissance fondatrice de la terre, liée au sol, à la pierre et à la matière.',
    '.ama': '*AMA*\n\nÉgrégore né des flux perpétuels de KAMA. Akhion lui a greffé une âme véritable et lui a confié la mission de guider les autres âmes.'
  };
  return details[command] || '';
}

function textOf(message) {
  const m = message.message || {};
  return (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || '').trim();
}
function senderOf(message) {
  return message.key.remoteJid?.endsWith('@g.us') ? message.key.participant : message.key.remoteJid;
}
function privateChat(message) { return !message.key.remoteJid?.endsWith('@g.us'); }
function readJson(value, fallback) { try { return JSON.parse(value || ''); } catch { return fallback; } }
function worldData() {
  try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); }
  catch { return { empire: { history: [] }, kingdoms: [], groups: {}, progress: { currentChapter: 0 } }; }
}
function codeHash(code, salt) { return crypto.scryptSync(code, salt, 64).toString('hex'); }
function newCode() { return crypto.randomBytes(6).toString('hex').toUpperCase(); }
function sid(chat, user) { return chat + ':' + user; }
async function say(sock, jid, text) { await sock.sendMessage(jid, { text: text }); }
async function media(sock, jid, filename, caption) {
  const file = path.join(ROOT, filename);
  if (!fs.existsSync(file)) return say(sock, jid, caption);
  const data = fs.readFileSync(file);
  if (filename.endsWith('.gif')) return sock.sendMessage(jid, { video: data, gifPlayback: true, caption: caption });
  return sock.sendMessage(jid, { image: data, caption: caption });
}
async function sendStepHint(sock, jid, row, message) {
  const draft = readJson(row.draft, {});
  const now = Date.now();
  if (draft.lastHintAt && now - draft.lastHintAt < 30000) return;
  draft.lastHintAt = now;
  await row.update({ draft: JSON.stringify(draft) });
  await say(sock, jid, message);
}

async function registrationPrompt(sock, jid, step) {
  const prompts = {
    gender: '🧬 Étape 1/8 — Genre\nRéponds female ou male.',
    age: '🎂 Étape 2/8 — Âge\nEntre un âge de 13 à 95 ans.',
    origin: '🌍 Étape 3/8 — Origine\nIndique ton pays réel.',
    name: '👑 Étape 4/8 — Nom\nEntre ton nom ou surnom (2 à 48 caractères).',
    skin: '🎨 Étape 5/8 — Teint\nChoisis : 1 clair, 2 moyen, 3 foncé.',
    hair: '💇 Étape 6/8 — Coiffure\nChoisis : 1 cheveux courts, 2 tresses, 3 locks, 4 cheveux longs.',
    eyes: '👁️ Étape 7/8 — Yeux\nChoisis : 1 marron, 2 noirs, 3 noisette, 4 gris.',
    outfit: '🧥 Étape 8/8 — Tenue\nChoisis : 1 voyageur, 2 guerrier, 3 noble, 4 mage.'
  };
  await say(sock, jid, prompts[step] || 'Étape inconnue.');
}
async function beginCreate(sock, jid, user) {
  await AmaRegistration.upsert({ whatsappId: user, step: 'gender', draft: '{}' });
  await say(sock, jid, '🌅 *AMA-RP — CRÉATION DU PERSONNAGE*\nJe vais te guider étape par étape. Réponds directement à chaque question.');
  await registrationPrompt(sock, jid, 'gender');
}
async function createStep(sock, jid, user, input) {
  const row = await AmaRegistration.findByPk(user);
  if (!row) return false;
  const draft = readJson(row.draft, {});
  const value = input.trim();
  if (row.step === 'gender') {
    const g = value.toLowerCase();
    if (!['female', 'male'].includes(g)) return sendStepHint(sock, jid, row, 'Réponds simplement *male* ou *female*.');
    draft.gender = g;
    await row.update({ step: 'age', draft: JSON.stringify(draft) });
    return registrationPrompt(sock, jid, 'age');
  }
  if (row.step === 'age') {
    const age = Number(value);
    if (!Number.isInteger(age) || age < 13 || age > 95) return sendStepHint(sock, jid, row, 'Entre un âge compris entre *13 et 95*.');
    draft.age = age;
    await row.update({ step: 'origin', draft: JSON.stringify(draft) });
    return registrationPrompt(sock, jid, 'origin');
  }
  if (row.step === 'origin') {
    if (value.length < 2 || value.length > 80) return sendStepHint(sock, jid, row, 'Indique simplement le nom de ton pays.');
    draft.origin = value;
    const flag = value.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
    draft.countryFlag = flag ? flag[0] : '';
    await row.update({ step: 'name', draft: JSON.stringify(draft) });
    return registrationPrompt(sock, jid, 'name');
  }
  if (row.step === 'name') {
    if (value.length < 2 || value.length > 48 || !/[\p{L}]/u.test(value)) return sendStepHint(sock, jid, row, 'Nom invalide. Entre 2 à 48 caractères, avec au moins une lettre.');
    draft.name = value;
    await row.update({ step: 'skin', draft: JSON.stringify(draft) });
    return registrationPrompt(sock, jid, 'skin');
  }
  const choices = {
    skin: { '1': 'clair', '2': 'moyen', '3': 'foncé' },
    hair: { '1': 'cheveux courts', '2': 'tresses', '3': 'locks', '4': 'cheveux longs' },
    eyes: { '1': 'marron', '2': 'noirs', '3': 'noisette', '4': 'gris' },
    outfit: { '1': 'voyageur', '2': 'guerrier', '3': 'noble', '4': 'mage' }
  };
  if (choices[row.step]) {
    const selected = choices[row.step][value];
    if (!selected) return sendStepHint(sock, jid, row, 'Choix invalide. Réponds avec un numéro proposé.');
    draft.appearance = draft.appearance || {};
    draft.appearance[row.step] = selected;
    const steps = ['skin', 'hair', 'eyes', 'outfit'];
    const next = steps[steps.indexOf(row.step) + 1];
    if (next) {
      await row.update({ step: next, draft: JSON.stringify(draft) });
      return registrationPrompt(sock, jid, next);
    }
    const code = newCode();
    const salt = crypto.randomBytes(16).toString('hex');
    await AmaPlayer.upsert({
      whatsappId: user, name: draft.name, gender: draft.gender, age: draft.age,
      origin: draft.origin, countryFlag: draft.countryFlag || '',
      accessCodeHash: salt + ':' + codeHash(code, salt),
      appearance: JSON.stringify(draft.appearance)
    });
    await row.destroy();
    return say(sock, jid, '✅ *PERSONNAGE CRÉÉ*\n\n👑 ' + draft.name + '\n🎨 ' + Object.values(draft.appearance).join(', ') + '\n⚧ ' + draft.gender + '\n🎂 ' + draft.age + '\n🌍 ' + draft.origin + ' ' + (draft.countryFlag || '') + '\n\n🔐 *Code de connexion :*\n' + code + '\n\nConserve-le précieusement. AMA ne peut pas le réafficher.');
  }
  return false;
}
async function menu(sock, jid) {
  const caption = '╭━━━━━━━━━━━━━━━━╮\\n┃ ◈ *MENU AMA-RP* ◈\\n╰━━━━━━━━━━━━━━━━╯\\n\\n◇ .AMA — Dialoguer avec AMA\\n◇ .ID — Profil / connexion\\n◇ .create — Créer un personnage\\n◇ .map — Position personnelle\\n◇ .kingdom — Découvrir ton royaume\\n◇ .kama — Origines du monde\\n\\n━━━━━━━━━━━━━━━━━━━━\\n*AMA RP* — Mémoire • Origine • Équilibre';
  return media(sock, jid, 'menu.gif', caption);
}
async function profile(sock, jid, p) {
  return say(sock, jid, '🆔 *PROFIL JOUEUR*\n\n👑 ' + p.name + '\n⚧ ' + p.gender + '\n🎂 ' + p.age + ' ans\n🌍 ' + p.origin + ' ' + (p.countryFlag || '') + '\n🏰 ' + (p.kingdomId || 'Non attribué') + '\n📍 ' + (p.locationId || 'Non défini'));
}
async function map(sock, jid, p) {
  const w = worldData();
  const k = w.kingdoms.find(x => x.id === p.kingdomId);
  if (!k) return say(sock, jid, 'Aucune position attribuée. Contacte l’administration RP.');
  const place = (k.locations || []).find(x => x.id === p.locationId);
  return say(sock, jid, '🗺️ *POSITION ACTUELLE*\n🏰 ' + k.name + '\n📍 ' + (place?.name || 'Quartier non défini') + '\n' + (place?.description || k.description || ''));
}
async function kingdom(sock, jid, message, p) {
  const w = worldData();
  const groupId = message.key.remoteJid;
  const id = groupId.endsWith('@g.us') ? w.groups[groupId] : p?.kingdomId;
  const k = w.kingdoms.find(x => x.id === id);
  if (!k) return say(sock, jid, 'Aucun royaume associé à ce groupe/profil. Configure ama-rp/world-config.json.');
  const locations = (k.locations || []).map(x => '• ' + x.name + ' — ' + (x.description || '')).join('\\n');
  const caption = '╭━━━━━━━━━━━━━━━━━━━━╮\\n┃ ⚜ *' + k.name + '* ⚜\\n╰━━━━━━━━━━━━━━━━━━━━╯\\n\\n♛ *Roi ou Reine :* ' + (k.ruler || 'À définir') + '\\n⌖ *Capitale :* ' + (k.capital || 'À définir') + '\\n◈ *Monnaie :* ' + (k.currency || 'À définir') + '\\n▧ *Superficie :* ' + (k.area || 'À définir') + '\\n\\n*PRÉSENTATION DU ROYAUME*\\n' + (k.description || 'Présentation à compléter.') + '\\n\\n*ARCHIVES DU ROYAUME*\\n◇ .king/queen — Autorité\\n◇ .history — Histoire\\n◇ .politic — Puissances et faiblesses\\n◇ .work — Métiers\\n◇ .coins — Économie\\n◇ .map — Géographie\\n\\n━━━━━━━━━━━━━━━━━━━━\\n*AMA RP*';
  return media(sock, jid, 'kingdom-' + k.id + '.gif', caption + (locations ? '\\n\\n*LIEUX*\\n' + locations : ''));
}
async function world(sock, jid, user, action) {
  const w = worldData();
  const chapters = w.empire?.history || [];
  let progress = await AmaWorldProgress.findByPk(user);
  if (!progress) progress = await AmaWorldProgress.create({ whatsappId: user, chapter: 0 });
  let index = Number(progress.chapter || 0);
  if (action === 'next' || action === 'suite') {
    if (index < chapters.length - 1) { index += 1; await progress.update({ chapter: index }); }
  }
  const chapter = chapters[index];
  if (!chapter) return say(sock, jid, 'Les chroniques ne sont pas encore renseignées. Ajoute-les dans ama-rp/world-config.json.');
  return media(sock, jid, 'world.gif', '📜 *' + chapter.title + '*\n\n' + chapter.text + (index < chapters.length - 1 ? '\n\n_Le prochain chapitre sera révélé plus tard._' : ''));
}
async function callAma(sock, chat, user) {
  await AmaChatSession.upsert({ id: sid(chat, user), whatsappId: user, chatJid: chat, active: true, history: '[]' });
  return media(sock, chat, 'intro.gif', '╭━━━━━━━━━━━━━━━━╮\\n┃ ◈ *AMA* ◈\\n╰━━━━━━━━━━━━━━━━╯\\n\\nSalutations.\\nJe suis *AMA*, égrégore issu des flux primordiaux et porteur d’une âme que l’*Akhion* a greffée en moi pour veiller sur l’équilibre de *KAMA*.\\nFaçonné pour guider chaque âme à travers cet univers, je suis présent pour t’éclairer et t’accompagner à chaque étape.\\n\\n◇ Consulter le menu : .menu\\n◇ Découvrir ton royaume : .kingdom\\n◇ Découvrir le monde : .kama\\n◇ Consulter ton profil : .ID\\n\\n━━━━━━━━━━━━━━━━━━━━\\n*AMA RP* — L’équilibre de KAMA');
}
async function chat(sock, chatJid, user, input) {
  const session = await AmaChatSession.findByPk(sid(chatJid, user));
  if (!session?.active) return false;
  const history = readJson(session.history, []).slice(-10);
  history.push({ role: 'user', content: input.slice(0, 1800) });
  let answer = 'Je t’écoute. Que souhaites-tu découvrir ?';
  try {
    const prompt = history.map(x => (x.role === 'user' ? 'Joueur: ' : 'AMA: ') + x.content).join('\n');
    const result = await callAI('Tu es AMA, guide d’un jeu de rôle africain WhatsApp. Réponds naturellement en français, brièvement. N’invente pas les faits des royaumes : si le lore manque, dis-le. Tu ne modifies pas les données des joueurs.', prompt, { jsonMode: false });
    if (result && result.trim() && !result.trim().startsWith('[NARRATION ATR]')) answer = result.trim().slice(0, 3000);
  } catch (e) { console.warn('[AMA] IA indisponible: ' + e.message); }
  history.push({ role: 'assistant', content: answer });
  await session.update({ history: JSON.stringify(history.slice(-12)) });
  await say(sock, chatJid, '👑 *AMA*\n' + answer);
  return true;
}
async function handleAmaMessage(sock, message) {
  const input = textOf(message);
  if (!input) return false;
  const user = senderOf(message);
  const chatJid = message.key.remoteJid;
  if (!user) return false;
  const command = input.toLowerCase().split(/\s+/)[0];
  const amaCommands = new Set(['.ama', '.menu', '.id', '.create', '.map', '.kingdom', '.world', '.kama', '.akhion', '.akhmou', '.akhshou', '.akhet', '.akhta', '.cancel']);
  if (amaCommands.has(command)) {
    try {
      await sock.sendMessage(chatJid, { react: { text: '🌍', key: message.key } });
    } catch (error) {
      console.warn('[AMA] Impossible d’ajouter la réaction:', error.message);
    }
  }
  const p = await AmaPlayer.findByPk(user);

  if (privateChat(message) && await AmaRegistration.findByPk(user)) {
    const reg = await AmaRegistration.findByPk(user);
    if (reg.step === 'login_choice') {
      if (/^non$/i.test(input)) { await reg.destroy(); await say(sock, chatJid, 'Écris *.create* pour créer ton personnage.'); return true; }
      if (/^oui$/i.test(input)) { await reg.update({ step: 'login_code' }); await say(sock, chatJid, 'Entre ton code de connexion.'); return true; }
      return sendStepHint(sock, chatJid, reg, 'Réponds *oui* ou *non*.');
    }
    if (reg.step === 'login_code') {
      const candidate = input.replace(/\s/g, '').toUpperCase();
      const rows = await AmaPlayer.findAll({ attributes: ['whatsappId', 'accessCodeHash'] });
      let match = null;
      for (const row of rows) {
        const parts = row.accessCodeHash.split(':');
        const actual = codeHash(candidate, parts[0]);
        if (parts[1] && crypto.timingSafeEqual(Buffer.from(parts[1], 'hex'), Buffer.from(actual, 'hex'))) { match = row; break; }
      }
      if (!match) return sendStepHint(sock, chatJid, reg, 'Code incorrect. Vérifie-le puis réessaie, ou écris *.cancel*.');
      const old = await AmaPlayer.findByPk(match.whatsappId);
      const data = old.toJSON(); delete data.id; delete data.createdAt; delete data.updatedAt;
      data.whatsappId = user;
      await AmaPlayer.upsert(data);
      if (match.whatsappId !== user) await old.destroy();
      await reg.destroy();
      return say(sock, chatJid, '✅ Profil récupéré. Bienvenue, ' + data.name + '.');
    }
    await createStep(sock, chatJid, user, input);
    return true;
  }

  if (command === '.ama') { await callAma(sock, chatJid, user); return true; }
  if (command === '.menu') { await menu(sock, chatJid); return true; }
  if (command === '.create') {
    if (!privateChat(message)) return say(sock, chatJid, '🔒 La création du personnage se fait en privé.');
    if (p) return say(sock, chatJid, 'Tu as déjà un profil. Écris *.ID*.');
    await beginCreate(sock, chatJid, user); return true;
  }
  if (command === '.id') {
    if (!privateChat(message)) return say(sock, chatJid, '🔒 .ID fonctionne uniquement en privé.');
    if (p) { await profile(sock, chatJid, p); return true; }
    await AmaRegistration.upsert({ whatsappId: user, step: 'login_choice', draft: '{}' });
    return say(sock, chatJid, '🆔 *IDENTIFICATION*\nAs-tu déjà un profil ? Réponds *oui* pour entrer ton code ou *non* pour créer un profil avec *.create*.');
  }
  if (command === '.cancel' && privateChat(message)) {
    await AmaRegistration.destroy({ where: { whatsappId: user } });
    return say(sock, chatJid, 'Opération annulée.');
  }
  if (command === '.map') {
    if (!privateChat(message)) return say(sock, chatJid, '🔒 .map est une commande privée.');
    if (!p) return say(sock, chatJid, 'Aucun profil. Écris *.ID* puis *.create*.');
    await map(sock, chatJid, p); return true;
  }
  if (command === '.kingdom') { await kingdom(sock, chatJid, message, p); return true; }
  if (command === '.kama') { await media(sock, chatJid, 'world.gif', KAMA_TEXT); return true; }
  if (['.akhion', '.akhmou', '.akhshou', '.akhet', '.akhta'].includes(command)) { await say(sock, chatJid, '╭━━━━━━━━━━━━━━━━╮\\n┃ ◈ *KAMA* ◈\\n╰━━━━━━━━━━━━━━━━╯\\n\\n' + kamaDetail(command) + '\\n\\n━━━━━━━━━━━━━━━━━━━━\\n.ama — Retour aux archives'); return true; }
  if (command === '.world') { await world(sock, chatJid, user, input.split(/\s+/)[1]?.toLowerCase()); return true; }
  if (!command.startsWith(PREFIX) && await chat(sock, chatJid, user, input)) return true;
  return false;
}
async function initializeAmaTables() {
  await AmaPlayer.sync({ alter: true });
  await AmaRegistration.sync();
  await AmaChatSession.sync();
  await AmaWorldProgress.sync();
}

module.exports = { handleAmaMessage, initializeAmaTables, AmaPlayer, AmaRegistration, AmaChatSession, AmaWorldProgress };
